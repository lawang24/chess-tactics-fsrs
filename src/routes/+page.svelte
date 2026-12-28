<script lang="ts">
	import { onMount } from 'svelte';
	import { warmStockfish } from '$lib/mistakes/stockfish';
	import Mistakes from '$lib/mistakes/Mistakes.svelte';

	onMount(warmStockfish);
</script>

<svelte:head>
	<title>ChessAnki</title>
	<meta
		name="description"
		content="Review missed Lichess puzzles with spaced repetition."
	/>
</svelte:head>

<Mistakes />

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
