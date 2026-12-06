// OpenAI Responses API calls for the weekly fee waiver job: JSON extraction and web search,
// with retries on 429/5xx and a per-run call budget.

import { sleep } from './fetcher.ts';

export interface LlmOptions {
	apiKey: string;
	model: string;
	maxCalls: number;
	log: (msg: string) => void;
}

export class Llm {
	calls = 0;
	inputTokens = 0;
	outputTokens = 0;
	private opts: LlmOptions;

	constructor(opts: LlmOptions) {
		this.opts = opts;
	}

	get model() {
		return this.opts.model;
	}

	get budgetLeft() {
		return this.opts.maxCalls - this.calls;
	}

	private async call(body: Record<string, unknown>): Promise<any> {
		if (this.calls >= this.opts.maxCalls) throw new Error('LLM call budget used up for this run');
		this.calls++;
		for (let attempt = 1; attempt <= 5; attempt++) {
			const ctrl = new AbortController();
			const t = setTimeout(() => ctrl.abort(), 180_000);
			try {
				const res = await fetch('https://api.openai.com/v1/responses', {
					method: 'POST',
					signal: ctrl.signal,
					headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.opts.apiKey}` },
					body: JSON.stringify({ model: this.opts.model, ...body })
				});
				if (res.status === 429 || res.status >= 500) {
					const retryAfter = Number(res.headers.get('retry-after')) || 0;
					const wait = Math.max(retryAfter * 1000, 2000 * 2 ** attempt);
					this.opts.log(`  openai ${res.status}, retrying in ${Math.round(wait / 1000)}s`);
					await sleep(wait);
					continue;
				}
				const data = await res.json();
				if (!res.ok) throw new Error(`OpenAI ${res.status}: ${JSON.stringify(data?.error ?? data).slice(0, 300)}`);
				this.inputTokens += data?.usage?.input_tokens ?? 0;
				this.outputTokens += data?.usage?.output_tokens ?? 0;
				return data;
			} catch (e: any) {
				if (attempt === 5 || !/abort|fetch failed|ECONNRESET|ETIMEDOUT/i.test(String(e?.message ?? e?.name))) throw e;
				await sleep(2000 * 2 ** attempt);
			} finally {
				clearTimeout(t);
			}
		}
		throw new Error('OpenAI: too many retries');
	}

	/** Ask for a JSON object. */
	async json<T = any>(system: string, user: string): Promise<T> {
		const data = await this.call({
			instructions: system,
			input: user,
			reasoning: { effort: 'low' },
			text: { format: { type: 'json_object' } }
		});
		return parseJson(outputText(data)) as T;
	}

	/** Web search, returning the answer text (asked to be JSON) and the URLs it cited. */
	async search(system: string, user: string): Promise<{ text: string; urls: string[] }> {
		const data = await this.call({
			instructions: system,
			input: user,
			reasoning: { effort: 'low' },
			tools: [{ type: 'web_search', search_context_size: 'medium' }],
			include: ['web_search_call.action.sources']
		});
		const urls = new Set<string>();
		for (const item of data?.output ?? []) {
			for (const c of item?.content ?? []) for (const a of c?.annotations ?? []) if (a?.url) urls.add(a.url);
			for (const s of item?.action?.sources ?? []) if (s?.url) urls.add(s.url);
		}
		return { text: outputText(data), urls: [...urls] };
	}
}

function outputText(data: any): string {
	if (typeof data?.output_text === 'string') return data.output_text;
	const parts: string[] = [];
	for (const item of data?.output ?? []) {
		if (item?.type !== 'message') continue;
		for (const c of item?.content ?? []) if (typeof c?.text === 'string') parts.push(c.text);
	}
	return parts.join('\n');
}

export function parseJson(text: string): any {
	const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
	try {
		return JSON.parse(t);
	} catch {
		const start = t.indexOf('{');
		const end = t.lastIndexOf('}');
		if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
		throw new Error(`model did not return JSON: ${t.slice(0, 200)}`);
	}
}
