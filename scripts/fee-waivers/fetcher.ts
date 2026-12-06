// Polite page fetching for the weekly fee waiver job: robots.txt, per-host spacing,
// timeouts, size caps, a per-run budget, and HTML → plain text.

import { createHash } from 'node:crypto';

export const USER_AGENT =
	'AbroaducateFeeWaiverBot/1.0 (+https://www.abroaducate.com/fee-waivers; weekly check of official pages)';

const MAX_BYTES = 3_000_000;
const TIMEOUT_MS = 25_000;

export interface FetchedPage {
	url: string;
	finalUrl: string;
	status: number;
	ok: boolean;
	error?: string;
	text: string; // whole page as plain text
	relevant: string; // fee/waiver/deadline paragraphs only
	hash: string; // sha256 of `relevant`
	links: { href: string; text: string }[];
}

export interface FetcherOptions {
	minHostIntervalMs: number;
	maxFetches: number;
	log: (msg: string) => void;
}

export class Fetcher {
	private lastHit = new Map<string, number>();
	private robots = new Map<string, RobotsRule[]>();
	private cache = new Map<string, Promise<FetchedPage>>();
	private opts: FetcherOptions;
	fetchCount = 0;

	constructor(opts: FetcherOptions) {
		this.opts = opts;
	}

	get(url: string): Promise<FetchedPage> {
		const key = normaliseUrl(url);
		let p = this.cache.get(key);
		if (!p) {
			p = this.fetchPage(key);
			this.cache.set(key, p);
		}
		return p;
	}

	private async wait(host: string) {
		const last = this.lastHit.get(host) ?? 0;
		const gap = this.opts.minHostIntervalMs - (Date.now() - last);
		if (gap > 0) await sleep(gap);
		this.lastHit.set(host, Date.now());
	}

	private async allowedByRobots(u: URL): Promise<boolean> {
		let rules = this.robots.get(u.host);
		if (!rules) {
			rules = [];
			try {
				await this.wait(u.host);
				const res = await timedFetch(`${u.protocol}//${u.host}/robots.txt`);
				if (res.ok) rules = parseRobots(await res.text());
			} catch {
				/* no robots.txt = allowed */
			}
			this.robots.set(u.host, rules);
		}
		return robotsAllows(rules, u.pathname + u.search);
	}

	private async fetchPage(url: string): Promise<FetchedPage> {
		const empty = (status: number, error: string): FetchedPage => ({
			url, finalUrl: url, status, ok: false, error, text: '', relevant: '', hash: '', links: []
		});
		let u: URL;
		try {
			u = new URL(url);
		} catch {
			return empty(0, 'bad url');
		}
		if (!/^https?:$/.test(u.protocol)) return empty(0, 'not http');
		if (this.fetchCount >= this.opts.maxFetches) return empty(0, 'fetch budget used up for this run');
		if (!(await this.allowedByRobots(u))) return empty(0, 'blocked by robots.txt');

		for (let attempt = 1; attempt <= 2; attempt++) {
			this.fetchCount++;
			await this.wait(u.host);
			try {
				const res = await timedFetch(url);
				const type = res.headers.get('content-type') ?? '';
				if (res.status >= 500 && attempt === 1) {
					await sleep(5000);
					continue;
				}
				if (!res.ok) return empty(res.status, `HTTP ${res.status}`);
				if (!/html|text\/plain/i.test(type)) return empty(res.status, `unsupported content type ${type}`);
				const buf = await readCapped(res);
				const html = buf.toString('utf8');
				const text = htmlToText(html);
				const relevant = relevantText(text);
				return {
					url,
					finalUrl: res.url || url,
					status: res.status,
					ok: true,
					text,
					relevant,
					hash: sha256(relevant),
					links: extractLinks(html, res.url || url)
				};
			} catch (e: any) {
				if (attempt === 2) return empty(0, e?.name === 'AbortError' ? 'timeout' : String(e?.message ?? e));
				await sleep(5000);
			}
		}
		return empty(0, 'failed');
	}
}

async function timedFetch(url: string): Promise<Response> {
	const ctrl = new AbortController();
	const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
	try {
		return await fetch(url, {
			redirect: 'follow',
			signal: ctrl.signal,
			headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' }
		});
	} finally {
		clearTimeout(t);
	}
}

async function readCapped(res: Response): Promise<Buffer> {
	if (!res.body) return Buffer.from(await res.text());
	const chunks: Buffer[] = [];
	let size = 0;
	const reader = res.body.getReader();
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		chunks.push(Buffer.from(value));
		if (size > MAX_BYTES) {
			await reader.cancel();
			break;
		}
	}
	return Buffer.concat(chunks);
}

export interface RobotsRule {
	allow: boolean;
	pattern: string;
	re: RegExp;
}

/** Rules for User-agent: * (or a group naming this bot), with * and $ wildcards read the standard way (RFC 9309). */
export function parseRobots(txt: string): RobotsRule[] {
	const generic: RobotsRule[] = [];
	const own: RobotsRule[] = [];
	let groups: string[] = [];
	let sawRule = false;
	for (const raw of txt.split(/\r?\n/)) {
		const line = raw.replace(/#.*/, '').trim();
		const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
		if (!m) continue;
		const key = m[1].toLowerCase();
		const val = m[2].trim();
		if (key === 'user-agent') {
			if (sawRule) {
				groups = [];
				sawRule = false;
			}
			groups.push(val === '*' ? 'generic' : /abroaducate/i.test(val) ? 'own' : 'other');
		} else if (key === 'disallow' || key === 'allow') {
			sawRule = true;
			if (!val) continue; // an empty Disallow allows everything
			const rule = { allow: key === 'allow', pattern: val, re: robotsPattern(val) };
			if (groups.includes('own')) own.push(rule);
			if (groups.includes('generic')) generic.push(rule);
		}
	}
	return own.length ? own : generic;
}

function robotsPattern(p: string): RegExp {
	const anchored = p.endsWith('$');
	const body = (anchored ? p.slice(0, -1) : p)
		.split('*')
		.map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
		.join('.*');
	return new RegExp('^' + body + (anchored ? '$' : ''));
}

/** The longest matching rule wins, Allow wins a tie, and no match means allowed. */
export function robotsAllows(rules: RobotsRule[], pathAndQuery: string): boolean {
	let best: RobotsRule | null = null;
	for (const r of rules) {
		if (!r.re.test(pathAndQuery)) continue;
		if (!best || r.pattern.length > best.pattern.length || (r.pattern.length === best.pattern.length && r.allow)) best = r;
	}
	return best ? best.allow : true;
}

export function normaliseUrl(url: string): string {
	try {
		const u = new URL(url.trim());
		u.hash = '';
		return u.toString();
	} catch {
		return url.trim();
	}
}

export function sha256(s: string): string {
	return createHash('sha256').update(s).digest('hex');
}

export function sleep(ms: number) {
	return new Promise((r) => setTimeout(r, ms));
}

const ENTITIES: Record<string, string> = {
	amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
	rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', bull: '•', middot: '·'
};

export function decodeEntities(s: string): string {
	return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
		if (code[0] === '#') {
			const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
			return Number.isFinite(n) ? String.fromCodePoint(n) : m;
		}
		return ENTITIES[code.toLowerCase()] ?? m;
	});
}

export function htmlToText(html: string): string {
	let s = html
		.replace(/<!--[\s\S]*?-->/g, ' ')
		.replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1>/gi, ' ')
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/?(p|div|li|ul|ol|h[1-6]|tr|table|section|article|header|footer|nav|main|aside|dt|dd|blockquote)\b[^>]*>/gi, '\n')
		.replace(/<\/?(td|th)\b[^>]*>/gi, ' | ')
		.replace(/<[^>]+>/g, ' ');
	s = decodeEntities(s);
	return s
		.split('\n')
		.map((l) => l.replace(/[ \t ]+/g, ' ').trim())
		.filter(Boolean)
		.join('\n');
}

const RELEVANT = /fee|waiv|deadline|due date|apply by|application|international|code|webinar|info(rmation)? session|open house|event|visit day|mcnair|fellow|eligib|\$\s?\d/i;

/** Lines about fees, waivers and dates, with one line of context: what we hash and send to the model. */
export function relevantText(text: string, maxChars = 15000): string {
	const lines = text.split('\n');
	const keep = new Set<number>();
	lines.forEach((l, i) => {
		if (RELEVANT.test(l)) {
			keep.add(i - 1);
			keep.add(i);
			keep.add(i + 1);
		}
	});
	const out = lines.filter((_, i) => keep.has(i)).join('\n');
	return out.slice(0, maxChars);
}

export function extractLinks(html: string, base: string): { href: string; text: string }[] {
	const out: { href: string; text: string }[] = [];
	const re = /<a\b[^>]*href\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
	let m: RegExpExecArray | null;
	while ((m = re.exec(html))) {
		try {
			const href = normaliseUrl(new URL(decodeEntities(m[1]), base).toString());
			const text = decodeEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
			out.push({ href, text });
		} catch {
			/* skip */
		}
	}
	return out;
}

/** Normalised form for checking that a quote really appears on the page. */
export function normForQuote(s: string): string {
	return s
		.toLowerCase()
		.replace(/[‘’`´]/g, "'")
		.replace(/[“”]/g, '"')
		.replace(/[–—‑]/g, '-')
		.replace(/[^a-z0-9$%'"\-.,:/ ]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

export function quoteOnPage(quote: string | null | undefined, pageText: string): boolean {
	if (!quote) return false;
	const q = normForQuote(quote);
	if (q.length < 12) return false;
	return normForQuote(pageText).includes(q);
}

export function isEduHost(url: string | null | undefined): boolean {
	if (!url) return false;
	try {
		const h = new URL(url).hostname.toLowerCase();
		return h === 'edu' || h.endsWith('.edu');
	} catch {
		return false;
	}
}

/** Last two labels of a hostname (duke.edu for gradschool.duke.edu). */
export function siteOf(url: string): string {
	try {
		return new URL(url).hostname.toLowerCase().split('.').slice(-2).join('.');
	} catch {
		return '';
	}
}
