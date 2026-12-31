<script lang="ts">
	import type { Color } from 'chessground/types';
	import '../../../node_modules/chessground/assets/chessground.cburnett.css';

	export let destination: string;
	export let orientation: Color;
	export let choose: (piece: string) => void;
	export let layout = 'Strip';

	const choices = [
		['Queen', 'q'],
		['Knight', 'n'],
		['Rook', 'r'],
		['Bishop', 'b']
	];
	$: color = destination[1] === '8' ? 'white' : 'black';
	$: file = 'abcdefgh'.indexOf(destination[0]);
	$: column = orientation === 'white' ? file : 7 - file;
</script>

<div
	class="picker cg-wrap"
	role="group"
	aria-label="Promote pawn"
	class:strip={layout === 'Strip'}
	class:row={layout === 'Row'}
>
	<button class="veil" aria-label="Cancel promotion" onclick={() => choose('')}
	></button>
	<div
		class="pieces"
		class:reverse={color !== orientation}
		style:--file={column}
	>
		{#each choices as [name, code] (code)}
			<button
				class="choice"
				aria-label={'Promote to ' + name}
				onclick={() => choose(code)}
			>
				<svelte:element
					this={'piece'}
					class="{name.toLowerCase()} {color}"
					aria-hidden="true"
				/>
			</button>
		{/each}
	</div>
</div>

<style>
	.picker,
	.veil {
		position: absolute;
		inset: 0;
		border-radius: 6px;
		overflow: hidden;
	}
	.picker {
		z-index: 20;
	}
	button {
		padding: 0;
		border: 0;
		cursor: pointer;
	}
	.veil {
		background: rgb(239 242 242 / 70%);
	}
	.pieces {
		position: absolute;
		left: calc(var(--file) * 12.5%);
		width: 12.5%;
		display: flex;
		flex-direction: column;
	}
	.reverse {
		bottom: 0;
		flex-direction: column-reverse;
	}
	.choice {
		width: 100%;
		aspect-ratio: 1;
		border-radius: 50%;
		background: #b0b0b0;
		box-shadow: inset 0 0 25px 3px #808080;
	}
	.choice :global(piece) {
		display: block;
		width: 100%;
		height: 100%;
		background-size: contain;
		transform: scale(0.8);
		pointer-events: none;
	}
	.strip .pieces,
	.row .pieces {
		background: #fff;
		border-radius: 6px;
		box-shadow: 0 3px 14px #152a2840;
		overflow: hidden;
	}
	.row .pieces {
		width: 50%;
		left: 25%;
		top: 50%;
		bottom: auto;
		transform: translateY(-50%);
		flex-direction: row;
	}
	.row .choice {
		width: 25%;
	}
	:is(.strip, .row) .choice {
		background: white;
		box-shadow: none;
		border-radius: 0;
	}
	.picker .choice:is(:hover, :focus-visible) {
		box-shadow: inset 0 0 48px 8px #629924;
		border-radius: 0;
		outline-offset: -3px;
	}
	.choice:is(:hover, :focus-visible) :global(piece) {
		transform: none;
	}
	@media (prefers-reduced-motion: no-preference) {
		.choice,
		.choice :global(piece) {
			transition: 0.15s;
		}
	}
</style>
