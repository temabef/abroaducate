<script lang="ts">
	import type { PageData } from './$types';
	import SEO from '$lib/components/SEO.svelte';
	import FeeWaiverHero from '$lib/components/feeWaivers/FeeWaiverHero.svelte';
	import FeeWaiverDirectory from '$lib/components/feeWaivers/FeeWaiverDirectory.svelte';
	import { FEE_WAIVER_COUNTRIES } from '$lib/feeWaivers';

	let { data }: { data: PageData } = $props();
	let schoolCount = $derived(new Set(data.entries.map((e) => e.school.id)).size);
</script>

<SEO
	title="Graduate Application Fee Waivers 2027 for International Students | Abroaducate"
	description="Search universities that waive the graduate application fee for international students: no-fee schools, automatic waivers, info-session codes and hardship requests, each checked against the official page."
	keywords="application fee waiver, graduate application fee waiver, no application fee universities, fee waiver for international students"
/>

<div class="min-h-screen bg-slate-50">
	<FeeWaiverHero
		eyebrow="{schoolCount} schools checked against official pages"
		title="Application Fee Waivers 2027"
		subtitle="Universities that let international master's and PhD applicants apply for free."
	/>

	<main class="mx-auto max-w-6xl px-4 py-8 sm:px-6">
		<nav class="mb-6 flex flex-wrap gap-2 text-sm" aria-label="Countries">
			<span class="rounded-full bg-slate-900 px-3 py-1 font-semibold text-white">All countries</span
			>
			{#each Object.entries(FEE_WAIVER_COUNTRIES) as [seg, c]}
				<a
					href="/fee-waivers/{seg}"
					class="rounded-full border border-slate-200 bg-white px-3 py-1 font-medium text-slate-700 hover:border-orange-300"
					>{c.name}</a
				>
			{/each}
			<span class="rounded-full border border-dashed border-slate-300 px-3 py-1 text-slate-500"
				>UK, Canada and Europe soon</span
			>
		</nav>

		<FeeWaiverDirectory entries={data.entries} today={data.today} />

		<p class="mt-8 text-center text-sm text-slate-500">
			Waivers change often, so confirm on the official page before you pay.
			<a href="/fee-waivers/report" class="font-medium text-orange-600 hover:underline"
				>Report a change</a
			>
			·
			<a
				href="/blog/how-to-request-grad-school-application-fee-waiver-email-templates"
				class="font-medium text-orange-600 hover:underline">Waiver request email templates</a
			>
		</p>
	</main>
</div>
