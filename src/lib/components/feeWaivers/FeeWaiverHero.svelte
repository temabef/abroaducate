<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		eyebrow?: string;
		title: string;
		subtitle: string;
		children?: Snippet;
	}

	let { eyebrow = '', title, subtitle, children }: Props = $props();
</script>

<header class="fw-hero">
	<div class="relative z-10 mx-auto max-w-3xl">
		{#if eyebrow}
			<div
				class="mb-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-1.5 text-sm font-semibold text-slate-300"
			>
				<span class="h-2 w-2 rounded-full bg-emerald-400"></span>
				{eyebrow}
			</div>
		{/if}
		<h1 class="fw-title">{title}</h1>
		<p class="fw-subtitle">{subtitle}</p>
		{@render children?.()}
	</div>
</header>

<style>
	.fw-hero {
		position: relative;
		overflow: hidden;
		background: #0f172a;
		padding: 6.5rem 1.5rem 2.25rem;
		text-align: center;
	}
	.fw-hero::before {
		content: '';
		position: absolute;
		inset: 0;
		background: radial-gradient(circle at 50% -20%, rgba(249, 115, 22, 0.15), transparent 60%);
		pointer-events: none;
	}
	.fw-title {
		font-family: 'Outfit', sans-serif;
		font-size: clamp(2rem, 5vw, 3rem);
		font-weight: 800;
		color: white;
		letter-spacing: -0.02em;
		line-height: 1.15;
		margin-bottom: 0.75rem;
	}
	.fw-subtitle {
		font-size: 1rem;
		color: rgba(255, 255, 255, 0.72);
	}
</style>
