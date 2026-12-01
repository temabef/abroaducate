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
  renderDigestHTML,
  renderDigestText,
  unsubscribeUrl,
  type DigestContent
} from '$lib/server/scholarshipDigest';

// Create admin client for server operations
const supabase = createClient(PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

/**
 * Weekly job, called repeatedly by .github/workflows/cron-reminders.yml:
 *   phase "users"       — weekly digest to registered users, `batch_size` per call
 *   phase "subscribers" — weekly digest to newsletter subscribers who are not users
 *
 * Batches stay small because a Cloudflare Worker request may only make a limited
 * number of outbound calls (50 on the free plan). One digest call uses about
 * 7 + batch_size subrequests, so batch_size is capped at 40.
 */
const MAX_BATCH = 40;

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
        const r = await sendDigest(testEmail, content, true);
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
      const { data } = await supabase.auth.admin.listUsers({ page, perPage: batchSize });
      const users = data?.users ?? [];
      hasMore = users.length === batchSize;
      const emails = [...new Set(users.map((u) => u.email?.trim().toLowerCase()).filter(Boolean) as string[])];

      // Respect unsubscribes recorded on the newsletter list (also covers registered users)
      const { data: optedOut } = emails.length
        ? await supabase
            .from('newsletter_subscribers')
            .select('email')
            .in('email', emails)
            .or('status.eq.unsubscribed,scholarship_digest.eq.false')
        : { data: [] as any[] };
      const out = new Set((optedOut ?? []).map((r: any) => r.email.toLowerCase()));
      recipients = emails.filter((e) => !out.has(e)).map((email) => ({ email }));
      excluded = emails.length - recipients.length;
    } else {
      const { data: rows } = await supabase
        .from('newsletter_subscribers')
        .select('id, email')
        .eq('status', 'active')
        .eq('scholarship_digest', true)
        .order('id', { ascending: true })
        .range(offset, offset + batchSize - 1);
      const list = rows ?? [];
      hasMore = list.length === batchSize;
      const emails = list.map((r: any) => r.email.trim().toLowerCase());

      // Registered users already got it in the "users" phase
      const { data: registered } = emails.length
        ? await supabase.from('profiles').select('email').in('email', emails)
        : { data: [] as any[] };
      const reg = new Set((registered ?? []).map((r: any) => (r.email || '').toLowerCase()));
      recipients = list
        .filter((r: any) => !reg.has(r.email.trim().toLowerCase()))
        .map((r: any) => ({ email: r.email.trim().toLowerCase(), id: r.id }));
      excluded = list.length - recipients.length;
    }

    // Send with limited concurrency (Workers allow 6 open connections)
    let sent = 0;
    let failed = 0;
    const sentIds: string[] = [];
    const registeredPhase = phase === 'users';
    for (let i = 0; i < recipients.length; i += 5) {
      const chunk = recipients.slice(i, i + 5);
      const results = await Promise.all(chunk.map((r) => sendDigest(r.email, content, registeredPhase)));
      results.forEach((res, j) => {
        if (res.success) {
          sent++;
          if (chunk[j].id) sentIds.push(chunk[j].id!);
        } else failed++;
      });
    }

    if (sentIds.length) {
      await supabase.from('newsletter_subscribers').update({ last_email_sent: new Date().toISOString() }).in('id', sentIds);
    }

    console.log(`📧 Digest ${phase} offset=${offset}: sent=${sent} failed=${failed} excluded=${excluded} has_more=${hasMore}`);
    return json({ success: true, phase, offset, batch_size: batchSize, has_more: hasMore, sent, failed, excluded });
  } catch (error) {
    console.error('❌ Error in email cron job:', error);
    return json(
      { error: 'Failed to process emails', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
};

function sendDigest(email: string, content: DigestContent, registered: boolean) {
  return sendEmail({
    to: email,
    subject: digestSubject(content),
    html: renderDigestHTML(content, { email, registered }),
    text: renderDigestText(content, { email }),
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