import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { marked } from 'marked';
import { tagAffiliateLinks } from '$lib/utils/affiliateLinks';
import { loadFeeWaiverStatusForPost } from '$lib/server/feeWaivers';
import { todayIso } from '$lib/feeWaivers';

export const load: PageServerLoad = async ({ params, locals }) => {
  const supabase = locals.supabase;
  const { slug } = params;

  // Check if this is a WordPress migrated post (created before migration date).
  // Those live at /{slug} (root level), not /blog/{slug}.
  const { data: wordpressPost } = await supabase
    .from('blog_posts')
    .select('id')
    .eq('slug', slug)
    .eq('status', 'published')
    .lt('created_at', '2025-08-17T00:00:00Z')
    .maybeSingle();

  if (wordpressPost) {
    throw redirect(301, `/${slug}`);
  }

  // Load the post by slug — no date filter, just slug + published status
  const { data: post, error: fetchErr } = await supabase
    .from('blog_posts')
    .select('*')
    .eq('slug', slug)
    .eq('status', 'published')
    .maybeSingle();

  if (fetchErr || !post) {
    throw error(404, 'Blog post not found');
  }

  // Calculate reading time
  const reading_time = Math.max(1, Math.round((post.content?.split(/\s+/).length || 0) / 200));

  // Simple markdown to HTML conversion
  const { html, hasAffiliateLinks } = tagAffiliateLinks(renderMarkdown(post.content || ''));

  // Fetch related posts — only new posts (not WordPress-era), excluding current.
  // In parallel: the live fee waiver status box, if this post is a school's fee waiver guide.
  const [{ data: relatedRows }, feeWaiver] = await Promise.all([
    supabase
      .from('blog_posts')
      .select('id, title, slug, excerpt, cover_image_url, word_count, published_at')
      .eq('status', 'published')
      .lte('published_at', new Date().toISOString())
      .gte('created_at', '2025-08-17T00:00:00Z')
      .neq('id', post.id)
      .order('published_at', { ascending: false })
      .limit(4),
    loadFeeWaiverStatusForPost(supabase, slug).catch(() => null)
  ]);

  const related = (relatedRows ?? []).map((r: any) => {
    const reading_time = Math.max(1, Math.round((r.word_count ?? 0) / 200));

    return {
      id: r.id,
      title: r.title,
      slug: r.slug,
      excerpt: r.excerpt,
      thumbnail_url: r.cover_image_url,
      published_at: r.published_at,
      reading_time
    };
  });

  return {
    post: {
      ...post,
      reading_time
    },
    html,
    hasAffiliateLinks,
    related,
    feeWaiver: feeWaiver ? { ...feeWaiver, today: todayIso() } : null
  };
};

function renderMarkdown(text: string): string {
  if (!text) return '';
  try {
    const rawHtml = marked.parse(text, { gfm: true, breaks: true }) as string;
    
    // Wrap tables in responsive wrapper so mobile view never extends wide & tables can be scrolled smoothly
    const wrappedHtml = rawHtml.replace(
      /<table(?:\s[^>]*)?>[\s\S]*?<\/table>/gi,
      (match) => `<div class="table-responsive-wrapper"><div class="table-scroll-hint"><span class="hint-icon">⇄</span> Scroll horizontally to view full table</div><div class="table-responsive">${match}</div></div>`
    );

    return wrappedHtml;
  } catch (err) {
    console.error('Error parsing markdown:', err);
    return text;
  }
}