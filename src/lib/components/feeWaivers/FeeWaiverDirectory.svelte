<script lang="ts">
	import FeeWaiverEntryCard from './FeeWaiverEntryCard.svelte';
	import {
		DEGREE_LABELS,
		WAIVER_TYPE_LABELS,
		entryHasOpenRoute,
		matchesQuery,
		type FeeWaiverEntry,
		type WaiverType
	} from '$lib/feeWaivers';

	interface Props {
		entries: FeeWaiverEntry[];
		today: string;
	}

	let { entries, today }: Props = $props();

	let query = $state('');
	let degree = $state('');
	let type = $state<'' | WaiverType | 'free'>('');
	let intlOnly = $state(false);
	let openNow = $state(false);

	const typeOptions: Array<{ value: '' | WaiverType | 'free'; label: string }> = [
		{ value: '', label: 'Any waiver type' },
		{ value: 'free', label: 'Free to apply (no fee or automatic)' },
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

	function reset() {
		query = '';
		degree = '';
		type = '';
		intlOnly = false;
		openNow = false;
	}
</script>

<div>
	<div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
		<label class="sr-only" for="fw-search">Search schools</label>
		<input
			id="fw-search"
			type="search"
			bind:value={query}
			placeholder="Search a university, e.g. Duke, UWM, NYU Tandon"
			class="w-full rounded-xl border border-slate-200 px-4 py-3 text-slate-900 placeholder:text-slate-400 focus:border-orange-400 focus:outline-none focus:ring-2 focus:ring-orange-100"
			autocomplete="off"
		/>
		<div class="mt-3 flex flex-wrap items-center gap-3 text-sm">
			<select
				bind:value={degree}
				class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-800"
				aria-label="Degree level"
			>
				<option value="">Any degree level</option>
				{#each degreeOptions as d}<option value={d}>{DEGREE_LABELS[d] ?? d}</option>{/each}
			</select>
			<select
				bind:value={type}
				class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-800"
				aria-label="Waiver type"
			>
				{#each typeOptions as o}<option value={o.value}>{o.label}</option>{/each}
			</select>
			<label class="flex cursor-pointer items-center gap-2 text-slate-700">
				<input type="checkbox" bind:checked={intlOnly} class="h-4 w-4 accent-orange-500" />
				Open to international applicants
			</label>
			<label class="flex cursor-pointer items-center gap-2 text-slate-700">
				<input type="checkbox" bind:checked={openNow} class="h-4 w-4 accent-orange-500" />
				Usable right now
			</label>
		</div>
	</div>

	<p class="mt-5 text-sm text-slate-600" aria-live="polite">
		Showing {filtered.length}
		{filtered.length === 1 ? 'entry' : 'entries'} from {schoolCount}
		{schoolCount === 1 ? 'school' : 'schools'}.
		{#if filtered.length !== entries.length}<button
				type="button"
				onclick={reset}
				class="ml-1 font-medium text-orange-600 hover:underline">Clear filters</button
			>{/if}
	</p>

	{#if filtered.length}
		<div class="mt-4 grid gap-5 lg:grid-cols-2">
			{#each filtered as entry (entry.id)}
				<FeeWaiverEntryCard {entry} {today} />
			{/each}
		</div>
	{:else}
		<div
			class="mt-6 rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-600"
		>
			No schools match these filters yet.
			<a href="/fee-waivers/report" class="font-medium text-orange-600 hover:underline"
				>Tell us about a waiver we're missing</a
			>.
		</div>
	{/if}
</div>
