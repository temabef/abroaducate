import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  const supabase = locals.supabase;
  
  // Get query parameters
  const page = parseInt(url.searchParams.get('page') || '1');
  const search = url.searchParams.get('search') || '';
  const pageSize = 10;
  const offset = (page - 1) * pageSize;

  // Build query
  let query = supabase
    .from('blog_posts')
    .select('id, title, slug, excerpt, auto_excerpt, cover_image_url, published_at, word_count', { count: 'exact' })
    .eq('status', 'published')
    .lte('published_at', new Date().toISOString())
    .order('published_at', { ascending: false });

  // Add search filter if provided
  if (search) {
    query = query.or(`title.ilike.%${search}%,excerpt.ilike.%${search}%,content.ilike.%${search}%`);
  }

  // Apply pagination
  query = query.range(offset, offset + pageSize - 1);

  const { data: posts, error, count } = await query;

  if (error) {
    return {
      posts: [],
      total: 0,
      page,
      pageSize,
      search,
      totalPages: 1
    };
  }

  // Calculate reading time, auto-generate excerpts, and find thumbnail images
  // Reading time and fallback excerpt come from generated columns (word_count,
  // auto_excerpt) so this page never downloads full post bodies.
  const postsWithExtras = (posts || []).map(({ auto_excerpt, word_count, ...post }) => {
    const reading_time = Math.max(1, Math.round((word_count ?? 0) / 200));

    // Fallback excerpt: first ~150 characters, ending at a word boundary
    let fallback = auto_excerpt ?? '';
    if (fallback.length > 150) {
      fallback = fallback.substring(0, 150);
      const lastSpace = fallback.lastIndexOf(' ');
      fallback = (lastSpace > 100 ? fallback.substring(0, lastSpace) : fallback) + '...';
    }

    return {
      ...post,
      reading_time,
      excerpt: post.excerpt || fallback,
      thumbnail_url: post.cover_image_url
    };
  });

  const total = count || 0;
  const totalPages = Math.ceil(total / pageSize);

  return {
    posts: postsWithExtras,
    total,
    page,
    pageSize,
    search,
    totalPages
  };
};