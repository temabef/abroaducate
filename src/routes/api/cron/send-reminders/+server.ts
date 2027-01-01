import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { SUPABASE_SERVICE_ROLE_KEY } from '$env/static/private';
import { env } from '$env/dynamic/private';
import { PUBLIC_SUPABASE_URL } from '$env/static/public';
import { createClient } from '@supabase/supabase-js';
import { sendEmail } from '$lib/server/email.server';
import {
  loadDigestContent,
  hasDigestContent,
  digestSubject,
  prepareDigest,
  unsubscribeUrl
} from '$lib/server/scholarshipDigest';

// Create admin client for server operations
const supabase = createClient(PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

/**
 * Weekly job, called repeatedly by .github/workflows/cron-reminders.yml:
 *   phase "users"       — weekly digest to registered users, `batch_size` per call
 *   phase "subscribers" — weekly digest to newsletter subscribers who are not users
 *
 * Batches stay small because a free-plan Worker request is limited to 50 outbound
 * calls and very little CPU. One digest call uses up to 12 + batch_size subrequests.
 *
 * Every recipient is written to newsletter_email_logs as "pending" BEFORE sending and
 * skipped if already logged in the last few days. That makes retries and re-runs safe:
 * nobody gets the same digest twice, and a re-run picks up where a failed run stopped.
 */
const MAX_BATCH = 30;
const DIGEST_TYPE = 'scholarship_digest';
const RESEND_GUARD_DAYS = 5;
const KEEP_LOG_DAYS = 30;

const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString();

/** A failed query must fail the batch: treating it as "no rows" would end the run early. */
function check<T>(step: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${step}: ${res.error.message}`);
  return res.data;
}

export const POST: RequestHandler = async ({ request, platform }) => {
  try {
    let authHeader = request.headers.get('authorization') || request.headers.get('x-authorization');
    const cronSecret = env.CRON_SECRET || (platform as any)?.env?.CRON_SECRET;
    if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
      return json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body: any = await request.json().catch(() => ({}));
    const phase: string = body?.phase ?? 'users';
    const batchSize = Math.min(MAX_BATCH, Math.max(1, Number(body?.batch_size) || MAX_BATCH));
    const offset = Math.max(0, Number(body?.offset) || 0);
    const testEmail: string | null = typeof body?.test_email === 'string' && body.test_email ? body.test_email : null;

    // TEST MODE: send this week's digest to one address only
    if (testEmail) {
      const content = await loadDigestContent(supabase);
      const results: any = { test_mode: true, sent_to: testEmail };
      if (hasDigestContent(content)) {
        const r = await sendDigest(testEmail, prepareDigest(content, true));
        results.digest = { success: r.success, error: r.error, subject: digestSubject(content), closing_soon: content.closingSoon.length, new_this_week: content.newThisWeek.length };
      } else {
        results.digest = { skipped: true, reason: 'No scholarships closing soon or added this week' };
      }
      return json({ success: true, ...results });
    }

    if (phase !== 'users' && phase !== 'subscribers') {
      return json({ error: `Unknown phase "${phase}"` }, { status: 400 });
    }

    // ---------------- Digest phases
    const { data: digestFlag } = await supabase
      .from('newsletter_settings')
      .select('setting_value')
      .eq('setting_key', 'scholarship_digest_enabled')
      .maybeSingle();
    if (digestFlag?.setting_value === false) {
      return json({ success: true, phase, has_more: false, sent: 0, skipped_reason: 'digest disabled in newsletter_settings' });
    }

    const content = await loadDigestContent(supabase);
    if (!hasDigestContent(content)) {
      return json({ success: true, phase, has_more: false, sent: 0, skipped_reason: 'no scholarships to send' });
    }

    let recipients: { email: string; id?: string }[] = [];
    let hasMore = false;
    let excluded = 0;

    if (phase === 'users') {
      const page = Math.floor(offset / batchSize) + 1;
      const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: batchSize });
      if (error) throw new Error(`list users: ${error.message}`);
      const users = data?.users ?? [];
      hasMore = users.length === batchSize;
      const emails = [...new Set(users.map((u) => u.email?.trim().toLowerCase()).filter(Boolean) as string[])];

      // Respect unsubscribes recorded on the newsletter list (also covers registered users)
      const optedOut = emails.length
        ? check('opt-outs', await supabase
            .from('newsletter_subscribers')
            .select('email')
            .in('email', emails)
            .or('status.eq.unsubscribed,scholarship_digest.eq.false'))
        : [];
      const out = new Set((optedOut ?? []).map((r: any) => r.email.toLowerCase()));
      recipients = emails.filter((e) => !out.has(e)).map((email) => ({ email }));
      excluded = emails.length - recipients.length;
    } else {
      const rows = check('subscribers', await supabase
        .from('newsletter_subscribers')
        .select('id, email')
        .eq('status', 'active')
        .eq('scholarship_digest', true)
        .order('id', { ascending: true })
        .range(offset, offset + batchSize - 1));
      const list = rows ?? [];
      hasMore = list.length === batchSize;
      const emails = list.map((r: any) => r.email.trim().toLowerCase());

      // Registered users already got it in the "users" phase
      const registered = emails.length
        ? check('registered users', await supabase.from('profiles').select('email').in('email', emails))
        : [];
      const reg = new Set((registered ?? []).map((r: any) => (r.email || '').toLowerCase()));
      recipients = list
        .filter((r: any) => !reg.has(r.email.trim().toLowerCase()))
        .map((r: any) => ({ email: r.email.trim().toLowerCase(), id: r.id }));
      excluded = list.length - recipients.length;
    }

    // Skip anyone who already got (or is being sent) this week's digest
    let alreadySent = 0;
    if (recipients.length) {
      const logged = check('send log', await supabase
        .from('newsletter_email_logs')
        .select('email_address')
        .eq('email_type', DIGEST_TYPE)
        .in('status', ['pending', 'sent'])
        .gte('sent_at', daysAgo(RESEND_GUARD_DAYS))
        .in('email_address', recipients.map((r) => r.email)));
      const done = new Set((logged ?? []).map((r: any) => r.email_address));
      const before = recipients.length;
      recipients = recipients.filter((r) => !done.has(r.email));
      alreadySent = before - recipients.length;
    }

    let sent = 0;
    let failed = 0;
    if (recipients.length) {
      const fill = prepareDigest(content, phase === 'users');

      // Claim the batch before sending. If this insert fails, nothing is sent.
      const claims = check('claim batch', await supabase
        .from('newsletter_email_logs')
        .insert(recipients.map((r) => ({
          email_address: r.email,
          subscriber_id: r.id ?? null,
          subject_line: digestSubject(content),
          email_type: DIGEST_TYPE,
          status: 'pending',
          sent_at: new Date().toISOString()
        })))
        .select('id, email_address'));
      const claimId = new Map((claims ?? []).map((c: any) => [c.email_address, c.id as string]));

      // Send with limited concurrency (Workers allow 6 open connections)
      const ok: typeof recipients = [];
      const bad: typeof recipients = [];
      for (let i = 0; i < recipients.length; i += 5) {
        const chunk = recipients.slice(i, i + 5);
        const results = await Promise.all(chunk.map((r) => sendDigest(r.email, fill)));
        results.forEach((res, j) => (res.success ? ok : bad).push(chunk[j]));
      }
      sent = ok.length;
      failed = bad.length;

      // Bookkeeping only: the emails are out, so an error here must not fail the batch.
      const ids = (list: typeof recipients) => list.map((r) => claimId.get(r.email)).filter(Boolean) as string[];
      const subscriberIds = ok.map((r) => r.id).filter(Boolean) as string[];
      const updates = [];
      if (ok.length) updates.push(supabase.from('newsletter_email_logs').update({ status: 'sent' }).in('id', ids(ok)));
      if (bad.length) updates.push(supabase.from('newsletter_email_logs').update({ status: 'failed' }).in('id', ids(bad)));
      if (subscriberIds.length) updates.push(supabase.from('newsletter_subscribers').update({ last_email_sent: new Date().toISOString() }).in('id', subscriberIds));
      for (const res of await Promise.all(updates)) if (res.error) console.error('Digest bookkeeping error:', res.error.message);
    }

    // Keep the digest log small (only this job's own rows)
    if (phase === 'users' && offset === 0) {
      await supabase.from('newsletter_email_logs').delete().eq('email_type', DIGEST_TYPE).lt('sent_at', daysAgo(KEEP_LOG_DAYS));
    }

    console.log(`📧 Digest ${phase} offset=${offset}: sent=${sent} failed=${failed} excluded=${excluded} already_sent=${alreadySent} has_more=${hasMore}`);
    return json({ success: true, phase, offset, batch_size: batchSize, has_more: hasMore, sent, failed, excluded, already_sent: alreadySent });
  } catch (error) {
    console.error('❌ Error in email cron job:', error);
    return json(
      { error: 'Failed to process emails', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
};

function sendDigest(email: string, fill: ReturnType<typeof prepareDigest>) {
  return sendEmail({
    to: email,
    ...fill(email),
    sendToUnsubscribed: false,
    headers: { 'List-Unsubscribe': `<${unsubscribeUrl(email)}>` }
  });
}

// GET endpoint for manual testing
export const GET: RequestHandler = async ({ request, platform }) => {
  const authHeader = request.headers.get('authorization');
  const cronSecret = env.CRON_SECRET || (platform as any)?.env?.CRON_SECRET;
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return json({ error: 'Unauthorized' }, { status: 401 });
  }

  return json({
    message: 'Email cron job endpoint is active',
    timestamp: new Date().toISOString(),
    note: 'POST with {phase, offset} to send the weekly digest'
  });
}; 