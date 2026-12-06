// Claude API calls for the weekly fee waiver job: JSON extraction and web search,
// with a per-run call budget. The SDK retries 429/5xx itself (maxRetries below).

import Anthropic from '@anthropic-ai/sdk';

export interface LlmOptions {
	apiKey: string;
	model: string;
	maxCalls: number;
	log: (msg: string) => void;
}

// On a safety decline the API re-runs the request on a fallback model it picks per refusal category.
const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } as const;

export class Llm {
	calls = 0;
	inputTokens = 0;
	outputTokens = 0;
	private opts: LlmOptions;
	private client: Anthropic;

	constructor(opts: LlmOptions) {
		this.opts = opts;
		this.client = new Anthropic({ apiKey: opts.apiKey, maxRetries: 4, timeout: 300_000 });
	}

	get model() {
		return this.opts.model;
	}

	get budgetLeft() {
		return this.opts.maxCalls - this.calls;
	}

	private take() {
		if (this.calls >= this.opts.maxCalls) throw new Error('model call budget used up for this run');
		this.calls++;
	}

	private count(msg: any) {
		this.inputTokens += (msg?.usage?.input_tokens ?? 0) + (msg?.usage?.cache_read_input_tokens ?? 0);
		this.outputTokens += msg?.usage?.output_tokens ?? 0;
	}

	/** Ask for a JSON object (the system prompt describes its shape; callers validate every field). */
	async json<T = any>(system: string, user: string): Promise<T> {
		this.take();
		const msg: any = await this.client.beta.messages.create({
			model: this.opts.model,
			max_tokens: 16000,
			system: `${system}\nReply with the JSON object only, no prose and no code fences.`,
			messages: [{ role: 'user', content: user }],
			output_config: { effort: 'medium' },
			...FALLBACK
		} as any);
		this.count(msg);
		if (msg.stop_reason === 'refusal') throw new Error(`model declined (${msg.stop_details?.category ?? 'no category'})`);
		if (msg.stop_reason === 'max_tokens') throw new Error('model output was cut off (max_tokens)');
		return parseJson(textOf(msg)) as T;
	}

	/** Web search; returns the final answer text (asked to be JSON) and every URL it found or cited. */
	async search(system: string, user: string): Promise<{ text: string; urls: string[] }> {
		this.take();
		const messages: any[] = [{ role: 'user', content: user }];
		const urls = new Set<string>();
		let msg: any;
		for (let turn = 0; turn < 4; turn++) {
			msg = await this.client.beta.messages.create({
				model: this.opts.model,
				max_tokens: 16000,
				system,
				messages,
				tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 8 }],
				output_config: { effort: 'medium' },
				...FALLBACK
			} as any);
			this.count(msg);
			for (const block of msg.content ?? []) {
				if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
					for (const r of block.content) if (r?.url) urls.add(r.url);
				}
				for (const c of block.citations ?? []) if (c?.url) urls.add(c.url);
			}
			// A long server-tool turn can pause; send the content back to let it continue.
			if (msg.stop_reason !== 'pause_turn') break;
			messages.push({ role: 'assistant', content: msg.content });
		}
		if (msg?.stop_reason === 'refusal') throw new Error('model declined the search');
		return { text: textOf(msg), urls: [...urls] };
	}
}

function textOf(msg: any): string {
	return (msg?.content ?? [])
		.filter((b: any) => b.type === 'text')
		.map((b: any) => b.text)
		.join('\n');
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
