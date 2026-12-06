<script lang="ts">
	import FeeWaiverRow from './FeeWaiverRow.svelte';
	import {
		DEGREE_LABELS,
		WAIVER_TYPE_LABELS,
		entryHasOpenRoute,
		entryStatus,
		matchesQuery,
		type FeeWaiverEntry,
		type WaiverType
	} from '$lib/feeWaivers';

	interface Props {
		entries: FeeWaiverEntry[];
		today: string;
	}

	let { entries, today }: Props = $props();

	const PAGE_SIZE = 20;
	let page = $state(1);
	let sort = $state<'status' | 'name' | 'fee'>('status');

	let query = $state('');
	let degree = $state('');
	let type = $state<'' | WaiverType | 'free'>('');
	let intlOnly = $state(false);
	let openNow = $state(false);

	const typeOptions: Array<{ value: '' | WaiverType | 'free'; label: string }> = [
		{ value: '', label: 'Any waiver' },
		{ value: 'free', label: 'Free to apply' },
		{ value: 'event', label: WAIVER_TYPE_LABELS.event },
		{ value: 'request', label: WAIVER_TYPE_LABELS.request },
		{ value: 'code', label: WAIVER_TYPE_LABELS.code },
		{ value: 'partner_program', label: WAIVER_TYPE_LABELS.partner_program },
		{ value: 'none', label: WAIVER_TYPE_LABELS.none }
	];

	let degreeOptions = $derived(
		[...new Set(entries.flatMap((e) => e.degree_levels))].sort((a, b) =>
			(DEGREE_LABELS[a] ?? a).localeCompare(DEGREE_LABELS[b] ?? b)
		)
	);

	let filtered = $derived(
		entries.filter((e) => {
			if (!matchesQuery(e, query)) return false;
			if (degree && !e.degree_levels.includes(degree)) return false;
			if (type === 'free' && !(e.headline_type === 'no_fee' || e.headline_type === 'automatic'))
				return false;
			if (
				type &&
				type !== 'free' &&
				!e.routes.some((r) => r.waiver_type === type) &&
				e.headline_type !== type
			)
				return false;
			if (intlOnly && e.intl_eligible === 'no' && !e.routes.some((r) => r.intl_eligible === 'yes'))
				return false;
			if (openNow && !entryHasOpenRoute(e, today)) return false;
			return true;
		})
	);

	let schoolCount = $derived(new Set(filtered.map((e) => e.school.id)).size);

	const statusRank = { free: 0, open: 1, upcoming: 2, closed: 3, none: 4 } as const;
	let sorted = $derived(
		[...filtered].sort((a, b) => {
			if (sort === 'fee') {
				const fa = a.fee_amount ?? 9999;
				const fb = b.fee_amount ?? 9999;
				if (fa !== fb) return fa - fb;
			} else if (sort === 'status') {
				const d = statusRank[entryStatus(a, today)] - statusRank[entryStatus(b, today)];
				if (d) return d;
			}
			return a.school.name.localeCompare(b.school.name) || a.unit_name.localeCompare(b.unit_name);
		})
	);

	let pageCount = $derived(Math.max(1, Math.ceil(sorted.length / PAGE_SIZE)));
	let current = $derived(Math.min(page, pageCount));
	let visible = $derived(sorted.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE));

	// Any filter change sends you back to page 1.
	$effect(() => {
		void [query, degree, type, intlOnly, openNow, sort];
		page = 1;
	});

	let listTop: HTMLElement | undefined = $state();
	function goTo(p: number) {
		page = p;
		listTop?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	function reset() {
		query = '';
		degree = '';
		type = '';
		intlOnly = false;
		openNow = false;
	}
</script>

<div>
	<div class="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
		<label class="sr-only" for="fw-search">Search schools</label>
		<input
			id="fw-search"
			type="search"
			bind:value={query}
			placeholder="Search a university, e.g. Duke, UWM"
			class="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-slate-900 placeholder:text-slate-400 focus:border-orange-400 focus:ring-2 focus:ring-orange-100 focus:outline-none sm:min-w-64"
			autocomplete="off"
		/>
		<div class="flex flex-wrap items-center gap-2 text-sm">
			<select
				bind:value={degree}
				class="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-slate-800"
				aria-label="Degree level"
			>
				<option value="">Any degree</option>
				{#each degreeOptions as d}<option value={d}>{DEGREE_LABELS[d] ?? d}</option>{/each}
			</select>
			<select
				bind:value={type}
				class="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-slate-800"
				aria-label="Waiver type"
			>
				{#each typeOptions as o}<option value={o.value}>{o.label}</option>{/each}
			</select>
			<button
				type="button"
				aria-pressed={intlOnly}
				onclick={() => (intlOnly = !intlOnly)}
				class="rounded-full border px-3 py-1.5 font-medium transition {intlOnly
					? 'border-orange-500 bg-orange-50 text-orange-700'
					: 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}"
				>International OK</button
			>
			<button
				type="button"
				aria-pressed={openNow}
				onclick={() => (openNow = !openNow)}
				class="rounded-full border px-3 py-1.5 font-medium transition {openNow
					? 'border-orange-500 bg-orange-50 text-orange-700'
					: 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}">Open now</button
			>
		</div>
	</div>

	<div
		class="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600"
		bind:this={listTop}
		style="scroll-margin-top: 6rem"
	>
		<p aria-live="polite">
			{sorted.length}
			{sorted.length === 1 ? 'entry' : 'entries'} from {schoolCount}
			{schoolCount === 1 ? 'school' : 'schools'}
			{#if sorted.length !== entries.length}<button
					type="button"
					onclick={reset}
					class="ml-2 font-medium text-orange-600 hover:underline">Clear filters</button
				>{/if}
		</p>
		<label class="flex items-center gap-2">
			<span>Sort</span>
			<select
				bind:value={sort}
				class="rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-800"
			>
				<option value="status">Free and open first</option>
				<option value="fee">Lowest fee</option>
				<option value="name">A to Z</option>
			</select>
		</label>
	</div>

	{#if sorted.length}
		<div class="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
			<div
				class="hidden grid-cols-[minmax(0,2.4fr)_5.5rem_minmax(0,1.5fr)_6.5rem_8.5rem_1.25rem] gap-x-4 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold tracking-wide text-slate-500 uppercase md:grid"
				aria-hidden="true"
			>
				<span>University</span><span>Fee</span><span>How to get it</span><span>International</span
				><span>Status</span><span></span>
			</div>
			<ul>
				{#each visible as entry (entry.id)}
					<FeeWaiverRow {entry} {today} />
				{/each}
			</ul>
		</div>

		{#if pageCount > 1}
			<nav class="mt-4 flex items-center justify-center gap-1 text-sm" aria-label="Pages">
				<button
					type="button"
					class="rounded-md px-3 py-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
					disabled={current === 1}
					onclick={() => goTo(current - 1)}>Previous</button
				>
				{#each Array.from({ length: pageCount }, (_, i) => i + 1) as p}
					<button
						type="button"
						class="min-w-9 rounded-md px-2.5 py-1.5 font-medium {p === current
							? 'bg-slate-900 text-white'
							: 'text-slate-700 hover:bg-slate-100'}"
						aria-current={p === current ? 'page' : undefined}
						onclick={() => goTo(p)}>{p}</button
					>
				{/each}
				<button
					type="button"
					class="rounded-md px-3 py-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
					disabled={current === pageCount}
					onclick={() => goTo(current + 1)}>Next</button
				>
			</nav>
		{/if}
	{:else}
		<div
			class="mt-3 rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-600"
		>
			No schools match these filters.
			<a href="/fee-waivers/report" class="font-medium text-orange-600 hover:underline"
				>Tell us about one we're missing</a
			>.
		</div>
	{/if}
</div>
