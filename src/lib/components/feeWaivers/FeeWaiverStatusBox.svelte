<script lang="ts">
	import FeeWaiverEntryCard from './FeeWaiverEntryCard.svelte';
	import {
		countrySegment,
		formatDate,
		type FeeWaiverEntry,
		type FeeWaiverSchool
	} from '$lib/feeWaivers';

	interface Props {
		school: FeeWaiverSchool;
		entries: FeeWaiverEntry[];
		today: string;
	}

	let { school, entries, today }: Props = $props();
	let lastVerified = $derived(
		entries
			.map((e) => e.last_verified_on)
			.filter(Boolean)
			.sort()
			.at(-1) ?? ''
	);
	let seg = $derived(countrySegment(school.country_code));
</script>

<section
	class="fw-status not-prose my-8 rounded-2xl border-2 border-orange-200 bg-orange-50/50 p-4 sm:p-5"
	aria-labelledby="fw-status-title"
>
	<div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
		<h2 id="fw-status-title" class="text-lg font-bold text-slate-900">Current fee waiver status</h2>
		{#if lastVerified}
			<span class="text-sm text-slate-600"
				>Live from our database · last verified {formatDate(lastVerified)}</span
			>
		{/if}
	</div>

	<div class="space-y-4">
		{#each entries as entry (entry.id)}
			<FeeWaiverEntryCard {entry} showSchool={false} {today} />
		{/each}
	</div>

	{#if seg}
		<p class="mt-4 text-sm text-slate-700">
			Compare other schools on our <a
				href="/fee-waivers/{seg}"
				class="font-semibold text-orange-600 hover:underline">searchable fee waiver list</a
			>.
		</p>
	{/if}
</section>
