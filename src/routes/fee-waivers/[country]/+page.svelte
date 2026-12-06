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
		subtitle="{adj} master's and PhD programs that waive the application fee, with who qualifies, how to claim it and the date each was last verified."
	/>

	<main class="mx-auto max-w-6xl px-4 py-10 sm:px-6">
		<nav class="mb-6 text-sm text-slate-500" aria-label="Breadcrumb">
			<a href="/fee-waivers" class="hover:text-orange-600 hover:underline">Fee waivers</a>
			<span class="mx-1">/</span>
			<span class="text-slate-700">{data.country.name}</span>
		</nav>

		<FeeWaiverDirectory entries={data.entries} today={data.today} />

		<section
			class="mt-12 rounded-2xl border border-slate-200 bg-white p-6 text-[15px] leading-relaxed text-slate-700"
		>
			<h2 class="mb-2 text-lg font-bold text-slate-900">
				Before you pay any {adj} application fee
			</h2>
			<ul class="list-disc space-y-1.5 pl-5">
				<li>
					Request the waiver before you submit. Most schools will not refund a fee once it is paid.
				</li>
				<li>
					Use the same name and email for event registration and your application, since event
					waivers are matched by email.
				</li>
				<li>
					Many waivers are set by the department, not the graduate school. If the central page says
					no, ask your program directly.
				</li>
			</ul>
			<p class="mt-3">
				Spotted a new waiver or a change? <a
					href="/fee-waivers/report"
					class="font-medium text-orange-600 hover:underline">Report it here</a
				>.
			</p>
		</section>
	</main>
</div>
