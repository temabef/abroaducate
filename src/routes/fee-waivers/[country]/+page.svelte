<script lang="ts">
	import type { PageData } from './$types';
	import SEO from '$lib/components/SEO.svelte';
	import FeeWaiverHero from '$lib/components/feeWaivers/FeeWaiverHero.svelte';
	import FeeWaiverDirectory from '$lib/components/feeWaivers/FeeWaiverDirectory.svelte';

	let { data }: { data: PageData } = $props();
	let schoolCount = $derived(new Set(data.entries.map((e) => e.school.id)).size);
	let freeCount = $derived(
		new Set(
			data.entries
				.filter((e) => e.headline_type === 'no_fee' || e.headline_type === 'automatic')
				.map((e) => e.school.id)
		).size
	);
	let adj = $derived(data.country.adjective);
</script>

<SEO
	title="{adj} Universities with Application Fee Waivers 2027 (International Students) | Abroaducate"
	description="{schoolCount} {adj} universities and graduate schools checked for application fee waivers: which are free to apply, which give waivers for info sessions or on request, and which are open to international applicants."
	keywords="{adj} application fee waiver, {adj} universities no application fee, graduate application fee waiver {adj}"
/>

<div class="min-h-screen bg-slate-50">
	<FeeWaiverHero
		eyebrow="{schoolCount} {adj} schools · {freeCount} free to apply"
		title="{adj} Application Fee Waivers 2027"
		subtitle="Who waives the fee, who qualifies and how to claim it. Click any row for details."
	/>

	<main class="mx-auto max-w-6xl px-4 py-8 sm:px-6">
		<nav class="mb-4 text-sm text-slate-500" aria-label="Breadcrumb">
			<a href="/fee-waivers" class="hover:text-orange-600 hover:underline">Fee waivers</a>
			<span class="mx-1">/</span>
			<span class="text-slate-700">{data.country.name}</span>
		</nav>

		<FeeWaiverDirectory entries={data.entries} today={data.today} />

		<p class="mt-8 text-center text-sm text-slate-500">
			Request the waiver before you submit: most schools won't refund a paid fee.
			<a href="/fee-waivers/report" class="font-medium text-orange-600 hover:underline"
				>Report a change</a
			>
		</p>
	</main>
</div>
