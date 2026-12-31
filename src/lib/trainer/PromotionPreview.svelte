<script lang="ts">
	import TrainerBoard from './TrainerBoard.svelte';
	import Promotion from './Promotion.svelte';
	import { applyUciMove } from '$lib/chess';

	export let mobile: boolean;
	let layout = 'Strip';
	let orientation: 'black' | 'white';
	let flipped = false;
	let result = '';
	const fen = '6k1/2P2ppp/8/3b4/8/5P2/5KPP/8 w - - 0 43';
	$: move = result && result !== 'cancel' && applyUciMove(fen, 'c7c8' + result);
	$: orientation = flipped ? 'black' : 'white';
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape' && !result) result = 'cancel';
	}}
/>
<main class:mobile>
	<div class="board">
		<TrainerBoard positionFen={move ? move.fen : fen} {orientation} />
		{#if !result}
			<Promotion
				{layout}
				destination="c8"
				{orientation}
				choose={(code) => (result = code || 'cancel')}
			/>
		{/if}
	</div>
	<section>
		<h1 id="page-title">Pawn promotion</h1>
		<div class="options">
			{#each ['Lichess', 'Strip', 'Row'] as option (option)}
				<button
					aria-pressed={option === layout}
					onclick={() => {
						layout = option;
						result = '';
					}}>{option}</button
				>
			{/each}
		</div>
		<p aria-live="polite">
			{result === 'cancel'
				? 'Promotion canceled'
				: move
					? 'Played ' + move.san
					: 'Choose a piece to promote on c8.'}
		</p>
		<button onclick={() => (flipped = !flipped)}>Flip board</button>
		<button onclick={() => (result = '')}>Try again</button>
	</section>
</main>

<style>
	main {
		display: grid;
		grid-template-columns: 1fr 320px;
		gap: 24px;
		width: min(96%, 1100px, calc(100dvh + 280px));
		margin: 32px auto;
		align-items: start;
	}
	.board {
		position: relative;
		min-width: 0;
	}
	section {
		background: white;
		border: 1px solid #d3ddda;
		padding: 20px;
		border-radius: 12px;
	}
	h1 {
		margin: 0 0 16px;
		font-size: 22px;
	}
	.options {
		display: flex;
		gap: 4px;
	}
	button {
		background: #eff3f2;
		color: #25453e;
		font: inherit;
		font-weight: 600;
		font-size: 15px;
		padding: 12px;
		border: 0;
		border-radius: 7px;
		cursor: pointer;
		flex: 1;
	}
	button[aria-pressed='true'] {
		background: #146657;
		color: white;
	}
	p {
		font-size: 15px;
		margin: 20px 0;
	}
	main.mobile {
		grid-template-columns: 1fr;
		width: min(100%, 390px);
		gap: 12px;
		margin: 12px auto;
	}
	@media (max-width: 760px) {
		main {
			grid-template-columns: 1fr;
			width: 100%;
			margin: 12px auto;
			gap: 12px;
		}
	}
</style>
