<script lang="ts">
	import type { PageData } from './$types';
	import SEO from '$lib/components/SEO.svelte';
	import FeeWaiverHero from '$lib/components/feeWaivers/FeeWaiverHero.svelte';
	import FeeWaiverEntryCard from '$lib/components/feeWaivers/FeeWaiverEntryCard.svelte';
	import { formatDate, formatFee } from '$lib/feeWaivers';

	let { data }: { data: PageData } = $props();
	let school = $derived(data.school);
	let cycle = $derived(data.entries[0]?.cycle_year ?? new Date().getFullYear() + 1);
	let lastVerified = $derived(
		data.entries
			.map((e) => e.last_verified_on)
			.filter(Boolean)
			.sort()
			.at(-1) ?? ''
	);
	let lead = $derived(data.entries[0]);
</script>

<SEO
	title="{school.name} Application Fee Waiver {cycle}: Who Qualifies | Abroaducate"
	description="{school.name} graduate application fee: {lead
		? formatFee(lead)
		: ''}. {lead?.summary ?? ''}"
	dateModified={lastVerified}
/>

<div class="min-h-screen bg-slate-50">
	<FeeWaiverHero
		eyebrow={lastVerified ? `Last verified ${formatDate(lastVerified)}` : ''}
		title="{school.name} Application Fee Waiver {cycle}"
		subtitle="The current application fee, every way to get it waived, and whether international applicants qualify."
	/>

	<main class="mx-auto max-w-3xl px-4 py-10 sm:px-6">
		<nav class="mb-6 text-sm text-slate-500" aria-label="Breadcrumb">
			<a href="/fee-waivers" class="hover:text-orange-600 hover:underline">Fee waivers</a>
			<span class="mx-1">/</span>
			<a href="/fee-waivers/{data.country.segment}" class="hover:text-orange-600 hover:underline"
				>{data.country.name}</a
			>
			<span class="mx-1">/</span>
			<span class="text-slate-700">{school.name}</span>
		</nav>

		<div class="space-y-5">
			{#each data.entries as entry (entry.id)}
				<FeeWaiverEntryCard {entry} showSchool={false} today={data.today} />
			{/each}
		</div>

		<p class="mt-8 text-sm text-slate-600">
			Compare with other schools on the <a
				href="/fee-waivers/{data.country.segment}"
				class="font-medium text-orange-600 hover:underline"
				>{data.country.adjective} fee waiver list</a
			>.
		</p>
	</main>
</div>
