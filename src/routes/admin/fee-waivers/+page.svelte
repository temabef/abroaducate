<script lang="ts">
	import { enhance } from '$app/forms';

	let { data, form } = $props();

	const RISK_CLASS: Record<string, string> = {
		low: 'bg-gray-100 text-gray-700',
		medium: 'bg-amber-100 text-amber-800',
		high: 'bg-red-100 text-red-800'
	};
	const STATUS_CLASS: Record<string, string> = {
		applied: 'bg-green-100 text-green-800',
		reverted: 'bg-gray-100 text-gray-600',
		rejected: 'bg-gray-100 text-gray-600',
		failed: 'bg-red-100 text-red-800'
	};

	function when(iso: string | null) {
		if (!iso) return '';
		return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
	}

	function fieldRows(changes: Record<string, any>) {
		return Object.entries(changes ?? {}).filter(([f]) => f !== 'status');
	}
</script>

<svelte:head>
	<title>Fee waiver updates · Admin</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="max-w-5xl mx-auto px-4 py-8 space-y-8">
	<header class="flex flex-wrap items-end justify-between gap-4">
		<div>
			<h1 class="text-2xl font-bold text-gray-900">Fee waiver updates</h1>
			<p class="text-sm text-gray-600 mt-1">
				The weekly job checks every official page each Monday. Changes backed by a quote on the school's .edu page go
				live automatically; the rest wait here.
			</p>
		</div>
		<a href="/fee-waivers" class="text-sm text-blue-700 hover:underline">View the live directory →</a>
	</header>

	{#if data.missingTables}
		<div class="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
			The update tables are not in the database yet. Run
			<code>supabase/migrations/20261207000001_fee_waiver_auto_updates.sql</code> in the Supabase SQL editor.
		</div>
	{/if}

	{#if form?.message}
		<div class="rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-800">{form.message}</div>
	{/if}

	<!-- Pending -->
	<section class="space-y-3">
		<div class="flex items-center justify-between">
			<h2 class="text-lg font-semibold text-gray-900">Waiting for approval ({data.pending.length})</h2>
			{#if data.pending.length > 1}
				<form method="POST" action="?/approveAll" use:enhance>
					<button class="text-sm rounded-md bg-gray-900 px-3 py-1.5 text-white hover:bg-gray-700">Approve all</button>
				</form>
			{/if}
		</div>
		{#if !data.pending.length}
			<p class="text-sm text-gray-500">Nothing waiting.</p>
		{/if}
		{#each data.pending as c (c.id)}
			<article class="rounded-lg border border-gray-200 bg-white p-4">
				<div class="flex flex-wrap items-start justify-between gap-3">
					<div class="min-w-0 flex-1">
						<p class="text-sm font-medium text-gray-900">{c.label || c.payload?.school?.name || 'New entry'}</p>
						<p class="text-sm text-gray-700 mt-0.5">{c.description}</p>
						{#if fieldRows(c.changes).length}
							<table class="mt-2 text-xs text-gray-700">
								<tbody>
									{#each fieldRows(c.changes) as [field, v]}
										<tr>
											<td class="pr-3 py-0.5 text-gray-500">{field.replace(/_/g, ' ')}</td>
											<td class="pr-2 py-0.5 line-through text-gray-400">{v.old ?? '—'}</td>
											<td class="py-0.5 font-medium">{v.new ?? '—'}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						{/if}
						{#if c.action === 'add_school' || c.action === 'add_route'}
							<ul class="mt-2 text-xs text-gray-700 list-disc pl-4">
								{#each c.payload?.routes ?? [c.payload?.route].filter(Boolean) as r}
									<li>{r.title} ({r.waiver_type}{r.closes_on ? `, until ${r.closes_on}` : ''})</li>
								{/each}
							</ul>
						{/if}
						{#if c.evidence_quote}
							<blockquote class="mt-2 border-l-2 border-gray-300 pl-2 text-xs italic text-gray-600">“{c.evidence_quote}”</blockquote>
						{/if}
						<p class="mt-2 text-xs text-gray-500">
							<span class="rounded px-1.5 py-0.5 {RISK_CLASS[c.risk]}">{c.risk} risk</span>
							{#if c.reason}<span class="ml-1">{c.reason}</span>{/if}
							{#if c.evidence_url}
								· <a href={c.evidence_url} target="_blank" rel="noopener noreferrer" class="text-blue-700 hover:underline">source</a>
							{/if}
							· {when(c.created_at)}
						</p>
					</div>
					<div class="flex gap-2 shrink-0">
						<form method="POST" action="?/approve" use:enhance>
							<input type="hidden" name="id" value={c.id} />
							<button class="rounded-md bg-green-600 px-3 py-1.5 text-sm text-white hover:bg-green-700">Approve</button>
						</form>
						<form method="POST" action="?/reject" use:enhance>
							<input type="hidden" name="id" value={c.id} />
							<button class="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">Reject</button>
						</form>
					</div>
				</div>
			</article>
		{/each}
	</section>

	<!-- Recent -->
	<section class="space-y-2">
		<h2 class="text-lg font-semibold text-gray-900">Recent changes</h2>
		{#if !data.recent.length}
			<p class="text-sm text-gray-500">No changes yet.</p>
		{/if}
		<div class="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
			{#each data.recent as c (c.id)}
				<div class="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
					<div class="min-w-0 flex-1 text-sm">
						<span class="mr-1 rounded px-1.5 py-0.5 text-xs {STATUS_CLASS[c.status] ?? ''}">{c.status}</span>
						<span class="text-gray-900">{c.label || c.payload?.school?.name}</span>
						<span class="text-gray-600">· {c.description}</span>
						{#if c.status === 'failed' && c.reason}<span class="text-xs text-red-700"> ({c.reason})</span>{/if}
						<span class="text-xs text-gray-400"> · {when(c.applied_at ?? c.created_at)}</span>
					</div>
					{#if c.status === 'applied' && c.action !== 'reverify'}
						<form method="POST" action="?/undo" use:enhance>
							<input type="hidden" name="id" value={c.id} />
							<button class="text-xs rounded-md border border-gray-300 px-2 py-1 text-gray-700 hover:bg-gray-50">Undo</button>
						</form>
					{/if}
				</div>
			{/each}
		</div>
	</section>

	<!-- Runs -->
	<section class="space-y-2">
		<h2 class="text-lg font-semibold text-gray-900">Weekly runs</h2>
		{#if !data.runs.length}
			<p class="text-sm text-gray-500">No live run yet. Dry runs are not saved here; their results only appear in the GitHub Actions run summary.</p>
		{/if}
		<div class="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white text-sm">
			{#each data.runs as r, i (r.id)}
				<details class="px-4 py-2.5" open={i === 0}>
					<summary class="cursor-pointer">
						<span class="font-medium">{when(r.started_at)}</span>
						<span class="ml-2 rounded px-1.5 py-0.5 text-xs {r.status === 'completed' ? 'bg-green-100 text-green-800' : r.status === 'failed' ? 'bg-red-100 text-red-800' : 'bg-gray-100'}">{r.status}</span>
						<span class="ml-2 text-gray-600">
							{r.stats?.entries_checked ?? 0} checked · {r.stats?.entries_reconfirmed ?? 0} re-confirmed · {r.stats?.applied ?? 0} published ·
							{r.stats?.queued ?? 0} queued · {r.stats?.routes_closed ?? 0} closed
						</span>
					</summary>
					<pre class="mt-2 whitespace-pre-wrap text-xs text-gray-700">{r.summary_text || r.error || ''}</pre>
				</details>
			{/each}
		</div>
	</section>
</div>
