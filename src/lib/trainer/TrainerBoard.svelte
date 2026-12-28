<script lang="ts">
	import { onDestroy } from 'svelte';
	import { Chess } from 'chess.js';
	import { Chessground } from 'svelte-chessground';

	import { getLegalMoves } from '$lib/chess';
	import type { Config } from 'chessground/config';
	import type { Color, Key } from 'chessground/types';

	export let positionFen: string;
	export let orientation: Color;
	export let lastMove: Key[] | undefined = undefined;
	export let enabled = false;
	export let suggestion = '';
	$: board?.setAutoShapes(
		suggestion
			? [
					{
						orig: suggestion.slice(0, 2) as Key,
						dest: suggestion.slice(2, 4) as Key,
						brush: 'green'
					}
				]
			: []
	);

	export let syncKey = 0;
	export let onMove: (orig: Key, dest: Key) => void = () => {};

	let board: InstanceType<typeof Chessground> | undefined;
	onDestroy(() => board?.destroy());

	$: turnColor = getFenTurnColor(positionFen);
	$: chessgroundConfig = createChessgroundConfig(
		positionFen,
		turnColor,
		enabled,
		onMove
	);
	$: syncBoardToCurrentPosition(
		board,
		positionFen,
		lastMove,
		enabled,
		onMove,
		syncKey
	);

	function syncBoardToCurrentPosition(
		currentBoard: InstanceType<typeof Chessground> | undefined,
		currentFen: string,
		currentLastMove: Key[] | undefined,
		boardEnabled: boolean,
		moveHandler: (orig: Key, dest: Key) => void,
		syncSignal: number
	) {
		void syncSignal;

		const currentTurnColor = getFenTurnColor(currentFen);

		currentBoard?.set({
			fen: currentFen,
			turnColor: currentTurnColor,
			check: new Chess(currentFen).inCheck(),
			lastMove: currentLastMove,
			movable: {
				color: boardEnabled ? currentTurnColor : undefined,
				dests: boardEnabled ? getChessgroundDests(currentFen) : new Map(),
				showDests: true,
				events: {
					after: moveHandler
				}
			},
			draggable: {
				enabled: boardEnabled
			},
			selectable: {
				enabled: boardEnabled
			}
		});
	}

	function createChessgroundConfig(
		currentFen: string,
		color: Color,
		boardEnabled: boolean,
		moveHandler: (orig: Key, dest: Key) => void
	): Config {
		return {
			highlight: {
				lastMove: true,
				check: true
			},
			animation: {
				enabled: true,
				duration: 180
			},
			movable: {
				free: false,
				color,
				dests: boardEnabled ? getChessgroundDests(currentFen) : new Map(),
				showDests: true,
				events: {
					after: moveHandler
				}
			},
			premovable: {
				enabled: false
			},
			draggable: {
				enabled: boardEnabled
			},
			selectable: {
				enabled: boardEnabled
			},
			disableContextMenu: true,
			drawable: {
				enabled: true
			}
		};
	}

	function getChessgroundDests(currentFen: string): Map<Key, Key[]> {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- Chessground expects a plain Map for movable destinations.
		const dests = new Map<Key, Key[]>();

		for (const move of getLegalMoves(currentFen)) {
			const from = move.from as Key;
			const to = move.to as Key;
			const existing = dests.get(from) ?? [];
			existing.push(to);
			dests.set(from, existing);
		}

		return dests;
	}

	function getFenTurnColor(currentFen: string): Color {
		return currentFen.includes(' b ') ? 'black' : 'white';
	}
</script>

<section class="board-stage" aria-labelledby="page-title">
	<div class="board-wrap" aria-label="Current chess position">
		<!-- Chessground binds input only at mount. Use movable, selectable and
		     draggable to disable interaction while a move is being processed. -->

		<Chessground
			bind:this={board}
			fen={positionFen}
			{orientation}
			{turnColor}
			{lastMove}
			coordinates={true}
			config={chessgroundConfig}
		/>
	</div>
</section>

<style>
	.board-stage {
		width: 100%;
		min-width: 0;
		align-self: start;
	}
	.board-wrap {
		width: 100%;
		aspect-ratio: 1;
		overflow: hidden;
		border-radius: 6px;
		box-shadow: 0 3px 14px #152a281a;
	}
	.board-wrap :global(cg-board) {
		background-color: #f0d9b5;
		background-image: conic-gradient(
			#b88b64 25%,
			#f0d9b5 0 50%,
			#b88b64 0 75%,
			#f0d9b5 0
		);
		background-size: 25% 25%;
	}
	.board-wrap :global(coords coord) {
		font-weight: 700;
		font-size: clamp(9px, 1vw, 13px);
	}

	.board-wrap :global(.cg-wrap coords.files) {
		left: 0;
		bottom: 2px;
		height: auto;
		text-transform: none;
		text-align: right;
	}
	.board-wrap :global(.cg-wrap coords.files coord) {
		padding-right: 3px;
	}
	.board-wrap :global(.cg-wrap coords.ranks) {
		top: 2px;
		left: 3px;
	}
	.board-wrap :global(.cg-wrap coords.ranks coord) {
		transform: none;
	}
</style>
