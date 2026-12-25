<script lang="ts">
	import Mistakes from '$lib/mistakes/Mistakes.svelte';
</script>

<svelte:head>
	<title>Chess Tactics FSRS</title>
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
