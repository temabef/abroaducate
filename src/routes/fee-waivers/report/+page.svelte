<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import { PUBLIC_TURNSTILE_SITE_KEY } from '$env/static/public';
	import SEO from '$lib/components/SEO.svelte';
	import FeeWaiverHero from '$lib/components/feeWaivers/FeeWaiverHero.svelte';
	import { onMount } from 'svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let submitting = $state(false);
	let errors = $derived((form as any)?.errors ?? {});
	let values = $derived((form as any)?.values ?? {});

	let widget: HTMLDivElement | undefined = $state();

	// The Turnstile script renders .cf-turnstile on first load; after client-side navigation render it explicitly.
	onMount(() => {
		const ts = (window as any).turnstile;
		if (ts && widget && !widget.hasChildNodes())
			ts.render(widget, { sitekey: PUBLIC_TURNSTILE_SITE_KEY });
	});

	const types = [
		{ value: 'new_waiver', label: 'A new waiver or free application' },
		{ value: 'changed', label: 'A fee, date or rule has changed' },
		{ value: 'ended', label: 'A waiver has ended' },
		{ value: 'wrong_info', label: 'Something on this site is wrong' }
	];
</script>

<SEO
	title="Report a Fee Waiver Change | Abroaducate"
	description="Tell us about a new application fee waiver, or a change to one we list."
/>

<svelte:head>
	<meta name="robots" content="noindex" />
	<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
</svelte:head>

<div class="min-h-screen bg-slate-50">
	<FeeWaiverHero
		title="Report a fee waiver change"
		subtitle="Found a new waiver code, a free application, or something that changed? We check every report against the official page."
	/>

	<main class="mx-auto max-w-2xl px-4 py-10 sm:px-6">
		{#if form?.success}
			<div class="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-900">
				<h2 class="text-lg font-bold">Thank you, we've got it.</h2>
				<p class="mt-1">We'll check it against the official page and update the list.</p>
				<a href="/fee-waivers" class="mt-3 inline-block font-medium text-orange-600 hover:underline"
					>Back to fee waivers</a
				>
			</div>
		{:else}
			<form
				method="POST"
				class="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
				use:enhance={() => {
					submitting = true;
					return async ({ update }) => {
						await update({ reset: false });
						submitting = false;
						(window as any).turnstile?.reset?.();
					};
				}}
			>
				{#if errors.form}<p class="rounded-lg bg-red-50 p-3 text-sm text-red-700">
						{errors.form}
					</p>{/if}

				{#if data.entry}
					<input type="hidden" name="entry_id" value={data.entry.id} />
					<p class="text-sm text-slate-600">
						About: <span class="font-semibold text-slate-900">{data.entry.label}</span>
					</p>
				{:else}
					<div>
						<label for="school_name" class="mb-1 block text-sm font-semibold text-slate-800"
							>University and program</label
						>
						<input
							id="school_name"
							name="school_name"
							value={values.school_name ?? ''}
							maxlength="200"
							placeholder="e.g. Purdue University, MS Computer Science"
							class="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
						/>
						{#if errors.school_name}<p class="mt-1 text-sm text-red-600">
								{errors.school_name}
							</p>{/if}
					</div>
				{/if}

				<fieldset>
					<legend class="mb-1 text-sm font-semibold text-slate-800">What is this about?</legend>
					<div class="space-y-1.5">
						{#each types as t}
							<label class="flex items-center gap-2 text-slate-700">
								<input
									type="radio"
									name="report_type"
									value={t.value}
									checked={values.report_type === t.value}
									class="accent-orange-500"
								/>
								{t.label}
							</label>
						{/each}
					</div>
					{#if errors.report_type}<p class="mt-1 text-sm text-red-600">{errors.report_type}</p>{/if}
				</fieldset>

				<div>
					<label for="message" class="mb-1 block text-sm font-semibold text-slate-800"
						>What changed?</label
					>
					<textarea
						id="message"
						name="message"
						rows="5"
						maxlength="4000"
						required
						class="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
						placeholder="e.g. Attending the 14 Jan webinar gives a waiver code, and it's open to international applicants."
						>{values.message ?? ''}</textarea
					>
					{#if errors.message}<p class="mt-1 text-sm text-red-600">{errors.message}</p>{/if}
				</div>

				<div>
					<label for="evidence_url" class="mb-1 block text-sm font-semibold text-slate-800"
						>Link to the official page or email (optional)</label
					>
					<input
						id="evidence_url"
						name="evidence_url"
						type="url"
						value={values.evidence_url ?? ''}
						maxlength="1000"
						placeholder="https://"
						class="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
					/>
					{#if errors.evidence_url}<p class="mt-1 text-sm text-red-600">
							{errors.evidence_url}
						</p>{/if}
				</div>

				<div>
					<label for="reporter_email" class="mb-1 block text-sm font-semibold text-slate-800"
						>Your email (optional, only if you'd like a reply)</label
					>
					<input
						id="reporter_email"
						name="reporter_email"
						type="email"
						value={values.reporter_email ?? ''}
						maxlength="320"
						class="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
					/>
					{#if errors.reporter_email}<p class="mt-1 text-sm text-red-600">
							{errors.reporter_email}
						</p>{/if}
				</div>

				<div class="hidden" aria-hidden="true">
					<label>Website <input name="website" tabindex="-1" autocomplete="off" /></label>
				</div>

				<div class="cf-turnstile" data-sitekey={PUBLIC_TURNSTILE_SITE_KEY} bind:this={widget}></div>

				<button
					type="submit"
					disabled={submitting}
					class="rounded-xl bg-orange-500 px-5 py-2.5 font-semibold text-white hover:bg-orange-600 disabled:opacity-60"
				>
					{submitting ? 'Sending…' : 'Send report'}
				</button>
			</form>
		{/if}
	</main>
</div>
