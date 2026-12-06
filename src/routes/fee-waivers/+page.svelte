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
		subtitle="Which universities let international master's and PhD applicants apply for free, how to get the waiver, and when each one was last verified."
	/>

	<main class="mx-auto max-w-6xl px-4 py-10 sm:px-6">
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
				>UK, Canada and Europe coming soon</span
			>
		</nav>

		<FeeWaiverDirectory entries={data.entries} today={data.today} />

		<section
			class="mt-12 rounded-2xl border border-slate-200 bg-white p-6 text-[15px] leading-relaxed text-slate-700"
		>
			<h2 class="mb-2 text-lg font-bold text-slate-900">How this list stays current</h2>
			<p>
				Every entry links to the university's own page and shows the date we last checked it.
				Entries are re-checked at least every six months, and sooner when an event or waiver window
				closes. Waivers change often and many are set by individual departments, so always confirm
				on the official page before you pay. If you spot a change, please
				<a href="/fee-waivers/report" class="font-medium text-orange-600 hover:underline"
					>report it</a
				>.
			</p>
			<p class="mt-3">
				Need help asking for a waiver? Use our
				<a
					href="/blog/how-to-request-grad-school-application-fee-waiver-email-templates"
					class="font-medium text-orange-600 hover:underline">fee waiver request email templates</a
				>.
			</p>
		</section>
	</main>
</div>
