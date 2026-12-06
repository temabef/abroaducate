<script lang="ts">
	import {
		DEGREE_LABELS,
		ENTRY_STATUS_LABELS,
		WAIVER_TYPE_LABELS,
		WINDOW_LABELS,
		entryFreshness,
		entryStatus,
		formatDate,
		formatFee,
		routeWindow,
		schoolHref,
		type FeeWaiverEntry
	} from '$lib/feeWaivers';

	interface Props {
		entry: FeeWaiverEntry;
		today: string;
	}

	let { entry, today }: Props = $props();
	let open = $state(false);

	let status = $derived(entryStatus(entry, today));
	let due = $derived(entryFreshness(entry, today) === 'due');
	let levels = $derived(entry.degree_levels.map((d) => DEGREE_LABELS[d] ?? d).join(' · '));
	let detailsId = $derived(`fw-row-${entry.id}`);

	const statusTone: Record<string, string> = {
		free: 'bg-emerald-600 text-white',
		open: 'bg-emerald-100 text-emerald-800',
		upcoming: 'bg-sky-100 text-sky-800',
		closed: 'bg-slate-100 text-slate-500',
		none: 'bg-slate-100 text-slate-500'
	};
	const typeTone: Record<string, string> = {
		no_fee: 'text-emerald-700',
		automatic: 'text-emerald-700',
		event: 'text-sky-700',
		code: 'text-sky-700',
		request: 'text-amber-700',
		partner_program: 'text-violet-700',
		none: 'text-slate-500'
	};
	const intl: Record<string, { label: string; tone: string }> = {
		yes: { label: 'Yes', tone: 'text-emerald-700' },
		no: { label: 'No', tone: 'text-red-600' },
		unclear: { label: 'Unclear', tone: 'text-amber-700' }
	};
	const windowTone: Record<string, string> = {
		open: 'text-emerald-700',
		ongoing: 'text-emerald-700',
		upcoming: 'text-sky-700',
		closed: 'text-slate-400'
	};
</script>

<li class="border-b border-slate-100 last:border-b-0">
	<button
		type="button"
		class="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-left transition hover:bg-slate-50 md:grid-cols-[minmax(0,2.4fr)_5.5rem_minmax(0,1.5fr)_6.5rem_8.5rem_1.25rem] {open
			? 'bg-slate-50'
			: ''}"
		aria-expanded={open}
		aria-controls={detailsId}
		onclick={() => (open = !open)}
	>
		<span class="min-w-0">
			<span class="block truncate font-semibold text-slate-900">{entry.school.name}</span>
			<span class="block truncate text-xs text-slate-500"
				>{entry.unit_name}{#if levels}{' · '}{levels}{/if}</span
			>
		</span>
		<span class="text-right font-bold text-slate-900 md:text-left"
			>{entry.fee_amount === null ? '—' : formatFee(entry)}</span
		>
		<span class="text-sm font-medium {typeTone[entry.headline_type]} md:truncate"
			>{WAIVER_TYPE_LABELS[entry.headline_type]}</span
		>
		<span class="hidden text-sm md:block">
			<span class="font-medium {intl[entry.intl_eligible].tone}"
				>{intl[entry.intl_eligible].label}</span
			>
		</span>
		<span class="justify-self-end md:justify-self-start">
			<span class="rounded-full px-2 py-0.5 text-xs font-semibold {statusTone[status]}"
				>{ENTRY_STATUS_LABELS[status]}</span
			>
		</span>
		<svg
			class="hidden h-4 w-4 text-slate-400 transition md:block {open ? 'rotate-180' : ''}"
			viewBox="0 0 20 20"
			fill="currentColor"
			aria-hidden="true"
			><path
				fill-rule="evenodd"
				d="M5.23 7.21a.75.75 0 011.06.02L10 11.06l3.71-3.83a.75.75 0 111.08 1.04l-4.25 4.39a.75.75 0 01-1.08 0L5.21 8.27a.75.75 0 01.02-1.06z"
				clip-rule="evenodd"
			/></svg
		>
		<span class="col-span-2 text-xs md:hidden">
			<span class="text-slate-500">International:</span>
			<span class="font-medium {intl[entry.intl_eligible].tone}"
				>{intl[entry.intl_eligible].label}</span
			>
		</span>
	</button>

	{#if open}
		<div id={detailsId} class="bg-slate-50 px-4 pt-1 pb-4 text-sm text-slate-700">
			<p class="max-w-3xl leading-relaxed">{entry.summary}</p>
			{#if entry.fee_notes}<p class="mt-1 text-slate-500">Fee: {entry.fee_notes}</p>{/if}

			{#if entry.routes.length}
				<ul class="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
					{#each entry.routes as route (route.id)}
						{@const win = routeWindow(route, today)}
						<li class="px-3 py-2.5">
							<div class="flex flex-wrap items-baseline gap-x-2">
								<span class="font-semibold text-slate-900">{route.title}</span>
								{#if route.waiver_type !== 'none'}
									<span class="text-xs font-semibold {windowTone[win]}">{WINDOW_LABELS[win]}</span>
								{/if}
								{#if route.intl_eligible === 'no'}
									<span class="text-xs font-medium text-red-600"
										>Not for international applicants</span
									>
								{/if}
							</div>
							{#if route.eligibility}<p class="mt-0.5">
									<span class="text-slate-500">Who:</span>
									{route.eligibility}
								</p>{/if}
							{#if route.how_to_get}<p class="mt-0.5">
									<span class="text-slate-500">How:</span>
									{route.how_to_get}
								</p>{/if}
							{#if route.code}<p class="mt-0.5">
									<span class="text-slate-500">Code:</span>
									<code class="rounded bg-slate-100 px-1">{route.code}</code>
								</p>{/if}
							{#if route.opens_on || route.closes_on || route.apply_by || route.deadline_rule}
								<p class="mt-0.5">
									<span class="text-slate-500">When:</span>
									{#if route.opens_on || route.closes_on}{route.opens_on
											? formatDate(route.opens_on)
											: 'Now'} to {route.closes_on
											? formatDate(route.closes_on)
											: 'end of cycle'}.{/if}
									{#if route.apply_by}Apply by {formatDate(route.apply_by)}.{/if}
									{#if route.deadline_rule}{route.deadline_rule}{/if}
								</p>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}

			<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
				<a href={schoolHref(entry.school)} class="font-semibold text-orange-600 hover:underline"
					>Full guide →</a
				>
				<a
					href={entry.official_source_url}
					target="_blank"
					rel="noopener nofollow"
					class="font-medium text-slate-700 hover:underline">Official page</a
				>
				{#if entry.last_verified_on}
					<span class={due ? 'text-amber-700' : 'text-slate-500'}
						>Verified {formatDate(entry.last_verified_on)}{#if due}{' · '}due for re-check{/if}</span
					>
				{/if}
				<a href="/fee-waivers/report?entry={entry.id}" class="text-slate-500 hover:underline"
					>Report a change</a
				>
			</div>
		</div>
	{/if}
</li>
