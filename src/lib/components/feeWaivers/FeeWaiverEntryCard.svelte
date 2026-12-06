<script lang="ts">
	import {
		DEGREE_LABELS,
		INTL_LABELS,
		WAIVER_TYPE_LABELS,
		WINDOW_LABELS,
		entryFreshness,
		formatDate,
		formatFee,
		routeWindow,
		schoolHref,
		type FeeWaiverEntry
	} from '$lib/feeWaivers';

	interface Props {
		entry: FeeWaiverEntry;
		/** Show the school name as a link (directory); off on a school's own page / blog post. */
		showSchool?: boolean;
		today: string;
	}

	let { entry, showSchool = true, today }: Props = $props();

	let due = $derived(entryFreshness(entry, today) === 'due');
	let levels = $derived(entry.degree_levels.map((d) => DEGREE_LABELS[d] ?? d).join(' · '));

	const typeTone: Record<string, string> = {
		no_fee: 'bg-emerald-50 text-emerald-800 border-emerald-200',
		automatic: 'bg-emerald-50 text-emerald-800 border-emerald-200',
		event: 'bg-sky-50 text-sky-800 border-sky-200',
		code: 'bg-sky-50 text-sky-800 border-sky-200',
		request: 'bg-amber-50 text-amber-800 border-amber-200',
		partner_program: 'bg-violet-50 text-violet-800 border-violet-200',
		none: 'bg-slate-100 text-slate-700 border-slate-200'
	};
	const intlTone: Record<string, string> = {
		yes: 'text-emerald-700',
		no: 'text-red-700',
		unclear: 'text-amber-700'
	};
	const windowTone: Record<string, string> = {
		open: 'bg-emerald-600 text-white',
		ongoing: 'bg-emerald-50 text-emerald-800',
		upcoming: 'bg-sky-100 text-sky-800',
		closed: 'bg-slate-200 text-slate-600'
	};
</script>

<article class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
	<header class="flex items-start justify-between gap-3">
		<div class="min-w-0 flex-1">
			{#if showSchool}
				<h3 class="text-lg font-bold leading-snug text-slate-900">
					<a href={schoolHref(entry.school)} class="hover:text-orange-600">{entry.school.name}</a>
				</h3>
				<p class="text-sm text-slate-600">
					{entry.unit_name}{#if entry.school.region}<span class="text-slate-400"
							>{' · '}{entry.school.region}</span
						>{/if}
				</p>
			{:else}
				<h3 class="text-base font-bold leading-snug text-slate-900">{entry.unit_name}</h3>
			{/if}
			{#if levels}<p class="mt-0.5 text-xs font-medium uppercase tracking-wide text-slate-500">
					{levels} · {entry.entry_cycle}
				</p>{/if}
		</div>
		<div class="shrink-0 text-right">
			<div class="text-xl font-extrabold text-slate-900">{formatFee(entry)}</div>
			<div class="text-xs text-slate-500">application fee</div>
		</div>
	</header>

	<div class="mt-3 flex flex-wrap items-center gap-2 text-sm">
		<span class="rounded-full border px-2.5 py-0.5 font-semibold {typeTone[entry.headline_type]}">
			{WAIVER_TYPE_LABELS[entry.headline_type]}
		</span>
		<span class="font-medium {intlTone[entry.intl_eligible]}"
			>{INTL_LABELS[entry.intl_eligible]}</span
		>
	</div>

	<p class="mt-3 text-[15px] leading-relaxed text-slate-700">{entry.summary}</p>
	{#if entry.fee_notes}<p class="mt-1 text-sm text-slate-500">Fee: {entry.fee_notes}</p>{/if}

	{#if entry.routes.length}
		<ul class="mt-4 space-y-3">
			{#each entry.routes as route (route.id)}
				{@const win = routeWindow(route, today)}
				<li class="rounded-xl bg-slate-50 p-3.5">
					<div class="flex flex-wrap items-center gap-2">
						<span class="font-semibold text-slate-900">{route.title}</span>
						{#if route.waiver_type !== 'none'}
							<span class="rounded-full px-2 py-0.5 text-xs font-semibold {windowTone[win]}"
								>{WINDOW_LABELS[win]}</span
							>
						{/if}
						{#if route.intl_eligible !== 'yes'}
							<span class="text-xs font-medium {intlTone[route.intl_eligible]}">
								{route.intl_eligible === 'no'
									? 'Not for international applicants'
									: 'International eligibility unclear'}
							</span>
						{/if}
					</div>
					{#if route.eligibility}<p class="mt-1.5 text-sm text-slate-700">
							<span class="font-medium">Who:</span>
							{route.eligibility}
						</p>{/if}
					{#if route.nationality_notes}<p class="mt-1 text-sm text-slate-600">
							{route.nationality_notes}
						</p>{/if}
					{#if route.how_to_get}<p class="mt-1 text-sm text-slate-700">
							<span class="font-medium">How:</span>
							{route.how_to_get}
						</p>{/if}
					{#if route.code}<p class="mt-1 text-sm">
							<span class="font-medium">Code:</span>
							<code class="rounded bg-white px-1.5 py-0.5">{route.code}</code>
						</p>{/if}
					{#if route.opens_on || route.closes_on || route.apply_by || route.deadline_rule}
						<p class="mt-1 text-sm text-slate-600">
							<span class="font-medium text-slate-700">When:</span>
							{#if route.opens_on || route.closes_on}
								{route.opens_on ? formatDate(route.opens_on) : 'Now'} to {route.closes_on
									? formatDate(route.closes_on)
									: 'end of cycle'}.
							{/if}
							{#if route.apply_by}Submit your application by {formatDate(route.apply_by)}.{/if}
							{#if route.deadline_rule}{route.deadline_rule}{/if}
						</p>
					{/if}
					{#if route.limit_note}<p class="mt-1 text-sm text-slate-600">{route.limit_note}</p>{/if}
					{#if route.source_url}
						<a
							href={route.source_url}
							target="_blank"
							rel="noopener nofollow"
							class="mt-1.5 inline-block text-sm font-medium text-orange-600 hover:underline"
							>Source</a
						>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<footer
		class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-3 text-sm"
	>
		{#if entry.last_verified_on}
			<span class={due ? 'font-medium text-amber-700' : 'text-slate-600'}>
				Last verified {formatDate(entry.last_verified_on)}{#if due}
					· due for a re-check{/if}
			</span>
		{/if}
		<a
			href={entry.official_source_url}
			target="_blank"
			rel="noopener nofollow"
			class="font-medium text-orange-600 hover:underline">Official page</a
		>
		<a
			href="/fee-waivers/report?entry={entry.id}"
			class="text-slate-500 hover:text-slate-800 hover:underline">Report a change</a
		>
	</footer>
</article>
