<script lang="ts">
	import { onMount } from 'svelte';
	import { warmStockfish } from '$lib/mistakes/stockfish';
	import Mistakes from '$lib/mistakes/Mistakes.svelte';

	const preview =
		import.meta.env.DEV && typeof window !== 'undefined'
			? new URLSearchParams(window.location.search).get('promotion')
			: null;
	if (!preview) onMount(warmStockfish);
</script>

<svelte:head>
	<title>ChessAnki</title>
	<meta
		name="description"
		content="Review missed Lichess puzzles with spaced repetition."
	/>
</svelte:head>

{#if import.meta.env.DEV && preview}
	{#await import('$lib/trainer/PromotionPreview.svelte') then { default: Preview }}
		<Preview mobile={preview === 'mobile'} />
	{/await}
{:else}
	<Mistakes />
{/if}

<style>
	:global(body) {
		margin: 0;
		background: #e9eef0;
		color: #172026;
		font-family:
			Inter,
			ui-sans-serif,
			system-ui,
			-apple-system,
			BlinkMacSystemFont,
			'Segoe UI',
			sans-serif;
	}

	:global(*) {
		box-sizing: border-box;
	}
</style>
