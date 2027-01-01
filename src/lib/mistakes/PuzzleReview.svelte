<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import { analyze, type EngineLine } from './stockfish';
	import license from 'stockfish/Copying.txt?url';
	import { Chess } from 'chess.js';
	import type { Key } from 'chessground/types';
	import Promotion from '$lib/trainer/Promotion.svelte';
	import TrainerBoard from '$lib/trainer/TrainerBoard.svelte';
	import { applyUciMove } from '$lib/chess';
	import { isRetired, play, type Mistake } from './local';

	export let retirementDays: number;
	export let item: Mistake | null;
	export let ratingChange: { before: number; after: number } | undefined;
	export let puzzle: Mistake['puzzle'];
	export let busy: boolean;
	export let record: (solved: boolean) => Promise<boolean>;
	export let nextLabel: string;
	export let onNext: () => void;
	export let onHome: () => void;
	export let suspension: import('svelte').Snippet;
	export let onSuspend: () => void;

	// A new keyed component starts each attempt. Looking back never changes the grade.

	const black = puzzle.fen.includes(' b ');
	const first = Number(puzzle.fen.split(' ')[5]) || 1;
	const start = { fen: puzzle.fen, uci: puzzle.lastMove, san: '' };
	const positions = [start];
	for (const move of puzzle.solution)
		positions.push(applyUciMove(positions[positions.length - 1].fen, move));
	const last = positions.length - 1;
	let cursor = 0;
	let reached = 0;
	let flipped = false;
	let graded: boolean | null = null;
	let finished = false;
	let retrying = false;
	let failed = '';
	let preview: typeof start | null = null;
	let promotion = '';
	let pending = false;
	let playing = false;
	let timer: ReturnType<typeof setTimeout>;
	let syncKey = 0;
	let destroyed = false;
	let variation: typeof positions | null = null;
	let lines: EngineLine[] = [];
	let status = '';
	let stop: (() => void) | undefined;
	function evaluate(fen: string | null) {
		stop?.();
		lines = [];
		stop = fen
			? analyze(fen, (results, label) => {
					lines = results;
					status = label;
				})
			: undefined;
	}
	$: path = variation ?? positions;
	$: end = variation ? variation.length - 1 : reached;
	$: position = preview ?? path[cursor];
	$: evaluate(finished ? position.fen : null);
	$: history = cursor < reached && !finished;
	$: locked = busy || pending || !!preview || !!promotion;
	$: enabled = !locked && !playing && !history;
	$: lastMove = position.uci
		? [position.uci.slice(0, 2) as Key, position.uci.slice(2, 4) as Key]
		: undefined;
	$: heading = finished
		? retrying
			? 'Practice complete'
			: graded
				? 'Solved'
				: 'Missed'
		: history
			? 'Reviewing moves'
			: failed
				? 'Try again'
				: pending
					? 'Good move'
					: reached
						? 'Keep going'
						: black
							? 'Black to move'
							: 'White to move';
	$: detail = finished
		? !item
			? graded
				? 'Win recorded on Lichess.'
				: 'Loss recorded on Lichess. Retries are unrated.'
			: isRetired(item, retirementDays)
				? 'Retired from review. Your next interval exceeded ' +
					retirementDays +
					(retirementDays === 1 ? ' day.' : ' days.')
				: (retrying ? 'Original grade kept. ' : '') +
					'Next review ' +
					new Date(item.card.due).toLocaleString(undefined, {
						month: 'short',
						day: 'numeric',
						hour: 'numeric',
						minute: '2-digit'
					})
		: history
			? 'Return to the latest move to continue.'
			: failed
				? failed +
					' was incorrect. ' +
					(graded ? 'Your grade is unchanged.' : 'The miss is saved.')
				: pending
					? 'Waiting for the reply…'
					: retrying
						? 'Practice only. Your grade is saved.'
						: reached
							? 'Correct so far. Find the next move.'
							: 'Find the best continuation.';
	onDestroy(() => {
		stop?.();
		destroyed = true;
		clearTimeout(timer);
	});

	function seek(to: number) {
		if (locked) return;
		clearTimeout(timer);
		playing = false;
		cursor = Math.max(0, Math.min(to, end));
	}
	function autoplay() {
		if (playing) {
			seek(cursor);
			return;
		}
		if (cursor === end) cursor = 0;
		playing = true;
		function advance() {
			cursor++;
			if (cursor === end) playing = false;
			else timer = setTimeout(advance, 850);
		}
		timer = setTimeout(advance, 450);
	}
	function returnToSolution() {
		seek(reached);
		variation = null;
		cursor = reached;
	}
	function practice() {
		variation = null;
		seek(0);
		finished = false;
		reached = 0;
		retrying = true;
		failed = '';
	}
	async function saveOnce(solved: boolean) {
		if (graded === null) {
			if (!(await record(solved)) || destroyed) {
				syncKey++;
				return false;
			}
			graded = solved;
		}
		return true;
	}
	async function reveal() {
		if (locked || !(await saveOnce(false))) return;
		cursor = reached;
		reached = last;
		finished = true;
		failed = '';
		retrying = false;
		autoplay();
	}
	async function move(uci: string) {
		if (!enabled) return;
		const fen = position.fen;
		const legal = new Chess(fen)
			.moves({ verbose: true })
			.filter((m) => m.lan.startsWith(uci));
		if (!legal.length) {
			syncKey++;
			return;
		}
		if (legal.length > 1) {
			promotion = uci;
			syncKey++;
			return;
		}
		if (finished) {
			variation = [...path.slice(0, cursor + 1), applyUciMove(fen, uci)];
			cursor++;
			return;
		}
		failed = '';
		const result = play(fen, uci, puzzle.solution, reached);
		if (result.solved === false) {
			preview = applyUciMove(fen, uci);
			if (!(await saveOnce(false))) {
				preview = null;
				return;
			}
			failed = preview.san;
			retrying = true;
			timer = setTimeout(() => {
				preview = null;
				syncKey++;
			}, 460);
			return;
		}
		if (result.solved === true) {
			// Keep the move Chessground just played visible while the grade saves.
			preview = applyUciMove(fen, uci);
			if (!(await saveOnce(true))) {
				preview = null;
				return;
			}
			positions[reached + 1] = preview;
			preview = null;
			reached++;
			cursor = reached;
			finished = true;
			return;
		}
		reached++;
		cursor = reached;
		pending = true;
		timer = setTimeout(() => {
			reached++;
			cursor = reached;
			pending = false;
		}, 390);
	}
	async function promote(piece: string) {
		const uci = promotion;
		promotion = '';
		syncKey++;
		await tick();
		if (piece) void move(uci + piece);
	}
	function keyboard(event: KeyboardEvent) {
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		if (promotion && event.key === 'Escape') {
			promote('');
			return;
		}
		if (locked) return;
		switch (event.key) {
			case 'ArrowLeft':
				seek(cursor - 1);
				break;
			case 'ArrowRight':
				seek(cursor + 1);
				break;
			case 'Home':
				seek(0);
				break;
			case 'End':
				seek(end);
				break;
			case 'f':
			case 'F':
				flipped = !flipped;
				break;
			case 'Enter':
				if (
					!finished ||
					event.target instanceof HTMLButtonElement ||
					event.target instanceof HTMLAnchorElement
				)
					return;
				onNext();
				break;
			default:
				return;
		}
		event.preventDefault();
	}
</script>

<svelte:window onkeydown={keyboard} />
<div class="workspace" class:finished class:solving={!finished && !history}>
	<div class="surface">
		<TrainerBoard
			positionFen={position.fen}
			suggestion={lines[0]?.move ?? ''}
			orientation={black !== flipped ? 'black' : 'white'}
			{syncKey}
			{enabled}
			{lastMove}
			onMove={(from, to) => void move(from + to)}
		/>
		{#if lines[0]}
			<div
				class="evaluation"
				role="img"
				title={'Stockfish 19 Lite · ' + status}
				class:advantageBlack={lines[0].white < 50}
				class:reverse={black !== flipped}
				aria-label={'White evaluation ' + lines[0].score}
			>
				<div style:height={lines[0].white + '%'}></div>
				<b>{lines[0].score}</b>
			</div>
		{/if}
		{#if promotion}
			<Promotion
				destination={promotion.slice(2)}
				orientation={black !== flipped ? 'black' : 'white'}
				choose={promote}
			/>
		{/if}
	</div>

	<aside>
		<div class="panel">
			<div class="meta">
				<a
					href={'https://lichess.org/training/' + puzzle.id}
					target="_blank"
					rel="noreferrer"
					><span class="puzzle-id">Puzzle #{puzzle.id}</span><span
						class="open-lichess">Open on Lichess</span
					> ↗</a
				>
				<span>Puzzle Rating <b>{puzzle.rating}</b></span>
			</div>
			<div
				class="feedback"
				aria-live="polite"
				class:success={(finished && (graded || retrying)) ||
					(!finished && reached && !failed && !history)}
				class:failure={!history && (finished ? !graded && !retrying : !!failed)}
			>
				<div class="symbol" aria-hidden="true">
					{finished
						? graded || retrying
							? '✓'
							: '×'
						: history
							? '↶'
							: failed
								? '×'
								: reached
									? '✓'
									: black
										? '♚'
										: '♔'}
				</div>
				<div>
					<h1 id="page-title">{heading}</h1>
					{#if !finished || !ratingChange}
						<p
							class:hint={!finished &&
								!history &&
								!failed &&
								!reached &&
								!retrying}
						>
							{detail}
						</p>
					{/if}
					{#if ratingChange && (finished || failed)}
						{@const delta = ratingChange.after - ratingChange.before}
						<p
							class="rating-change"
							aria-label={`Lichess rating changed from ${ratingChange.before} to ${ratingChange.after}`}
						>
							{ratingChange.before}
							<svg
								width="17"
								height="17"
								viewBox="0 0 24 24"
								aria-hidden="true"
							>
								<path
									d="M4 12h16M14 6l6 6-6 6"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
							</svg>
							<strong>{ratingChange.after}</strong>
							<span class:gain={delta > 0} class:loss={delta < 0}
								>{delta > 0 ? '+' : delta < 0 ? '−' : ''}{Math.abs(delta)}</span
							>
						</p>
					{/if}
				</div>
			</div>
			<div class="notation">
				<div class="label">
					{variation ? 'Variation' : finished ? 'Solution' : 'Moves'}
				</div>
				<div class="line">
					{#if !reached}<span class="empty">Play a move on the board.</span
						>{/if}
					{#each path.slice(1, end + 1) as step, i (i)}
						{@const offset = i + Number(black)}
						{#if offset % 2 === 0 || !i}<span class="number"
								>{first + Math.floor(offset / 2)}{offset % 2 ? '…' : '.'}</span
							>{/if}
						<button
							disabled={locked}
							class:active={cursor === i + 1}
							aria-current={cursor === i + 1 ? 'step' : undefined}
							onclick={() => seek(i + 1)}>{step.san}</button
						>
					{/each}
				</div>
			</div>
			<nav aria-label="Move history">
				{#each ['First move', 'Previous move', 'Next move', 'Last move', 'Flip board'] as title, i (title)}
					<button
						aria-label={title}
						title={title + ' (' + ['Home', '←', '→', 'End', 'F'][i] + ')'}
						disabled={locked ||
							(i < 2 ? cursor === 0 : i < 4 && cursor === end)}
						onclick={() => {
							if (i === 4) flipped = !flipped;
							else seek([0, cursor - 1, cursor + 1, end][i]);
						}}
					>
						<svg
							viewBox="0 0 24 24"
							width="20"
							height="20"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path
								d={[
									'M6 5v14M18 5l-8 7 8 7',
									'M15 5l-8 7 8 7',
									'M9 5l8 7-8 7',
									'M18 5v14M6 5l8 7-8 7',
									'M3 8h17l-4-4M21 16H4l4 4'
								][i]}
							/>
						</svg>
					</button>
				{/each}
			</nav>
			<div class="actions">
				{#if finished}
					<button class="primary" disabled={busy} onclick={onNext}
						>{nextLabel}</button
					>
					{#if variation}
						<button disabled={locked} onclick={returnToSolution}
							>Return to solution</button
						>
					{/if}
					<div class="pair">
						<button disabled={locked} onclick={autoplay}
							>{playing
								? 'Pause'
								: cursor === end
									? 'Replay'
									: 'Play moves'}</button
						>
						<button disabled={locked} onclick={practice}>Practice again</button>
					</div>
				{:else if history}<button class="primary" onclick={() => seek(reached)}
						>Return to puzzle →</button
					>
				{:else}
					<button class="show" disabled={locked} onclick={reveal}
						>{item || graded !== null
							? 'Show solution'
							: 'Show solution (rated loss)'}</button
					>
				{/if}
			</div>
		</div>
		{#if finished}
			<div class="info">
				<p class="stats">
					{puzzle.plays.toLocaleString()} plays on Lichess {#if item}· {item
							.attempts.length}
						{item.attempts.length === 1 ? 'review' : 'reviews'}{/if}
				</p>
				<div class="tags">
					{#each puzzle.themes as theme (theme)}<span
							>{theme.replace(/([A-Z0-9])/g, ' $1')}</span
						>{/each}
				</div>
				<small
					>Stockfish 19 Lite ·
					<a
						href="https://github.com/nmrugg/stockfish.js/tree/v19.0.2"
						target="_blank"
						rel="noreferrer">Source</a
					>
					· <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- Vite asset URL for the bundled license -->
					<a href={license} download="Stockfish-GPLv3.txt">GPLv3</a></small
				>
			</div>
		{/if}
		<div class="links">
			{#if item && !isRetired(item, retirementDays)}
				{@render suspension()}
				<button class="suspend" disabled={busy} onclick={onSuspend}
					>Suspend puzzle</button
				>
			{:else}
				<button disabled={busy} onclick={onHome}>← Back to today</button>
			{/if}
		</div>
		<div class="help">
			<kbd>←</kbd> <kbd>→</kbd> Step through moves <kbd>F</kbd> Flip
		</div>
	</aside>
</div>

<style>
	.evaluation {
		position: absolute;
		right: calc(100% + 5px);
		top: 0;
		bottom: 0;
		width: 42px;
		display: flex;
		align-items: end;
		background: #263732;
		border: 1px solid #99aca5;
		border-radius: 5px;
		overflow: hidden;
	}
	.evaluation.reverse {
		align-items: start;
	}
	.evaluation div {
		background: white;
		width: 100%;
		transition: height 0.2s;
	}
	.evaluation b {
		position: absolute;
		inset-inline: 0;
		bottom: 6px;
		text-align: center;
		font: 700 11px/1.2 system-ui;
		font-variant-numeric: tabular-nums;
	}
	.evaluation.advantageBlack b {
		color: white;
	}
	.evaluation.reverse:not(.advantageBlack) b,
	.evaluation.advantageBlack:not(.reverse) b {
		top: 6px;
		bottom: auto;
	}
	.workspace {
		container-type: inline-size;
		display: grid;
		grid-template-columns: minmax(0, 1fr) clamp(306px, 29vw, 360px);
		width: min(100%, calc(100dvh - 110px + clamp(306px, 29vw, 360px) + 24px));
		margin: 24px auto;
		gap: 24px;
		align-items: start;
	}
	.surface {
		position: relative;
		min-width: 0;
		/* Reserve any space the evaluation bar needs beyond the page gutter. */
		margin-left: max(0px, 55px - (100vw - 100cqw) / 2);
	}
	aside {
		display: grid;
		gap: 14px;
		min-width: 0;
	}
	.panel,
	.info {
		border-radius: 12px;
		background: #fff;
		box-shadow: 0 3px 12px #24333309;
		border: 1px solid #d3ddda;
		overflow: hidden;
	}
	.meta,
	.links,
	.help,
	.feedback,
	nav,
	.line,
	.tags,
	.pair {
		display: flex;
		align-items: center;
	}
	.meta,
	.links {
		justify-content: space-between;
	}
	.meta {
		padding: 17px 20px;
		border-bottom: 1px solid #e4ebe8;
		font-size: 14px;
		color: #61736d;
	}
	.meta b {
		color: #243733;
		font-variant-numeric: tabular-nums;
	}
	a,
	button {
		color: #195947;
		font-weight: 650;
		text-decoration: none;
	}
	a:hover {
		text-decoration: underline;
	}
	button {
		font: inherit;
		font-size: 14px;
		font-weight: 620;
		cursor: pointer;
		border: none;
		background: none;
		border-radius: 7px;
		min-height: 42px;
		transition: background 0.12s;
	}
	button:hover:not(:disabled) {
		background: #e6efeb;
	}
	button:disabled {
		opacity: 0.36;
		cursor: default;
	}
	.feedback {
		gap: 15px;
		padding: 22px 20px;
		min-height: 118px;
	}
	h1,
	p {
		margin: 0;
	}
	h1 {
		font-size: 23px;
		letter-spacing: -0.65px;
		line-height: 1.16;
	}
	p {
		margin-top: 5px;
		font-size: 14px;
		line-height: 1.42;
		color: #536761;
	}
	.rating-change {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 16px;
		font-variant-numeric: tabular-nums;
	}
	.rating-change strong {
		color: #213f35;
	}
	.rating-change span {
		font-size: 14px;
		font-weight: 750;
		line-height: 1.3;
		padding: 3px 9px;
		border-radius: 6px;
		background: #e9eeec;
	}
	.rating-change .gain {
		color: #146045;
		background: #d4edde;
	}
	.rating-change .loss {
		color: #a63926;
		background: #ffded2;
	}
	.symbol {
		display: grid;
		place-items: center;
		flex: 0 0 48px;
		height: 48px;
		background: #f5f6f4;
		border: 1px solid #dce5e0;
		font:
			32px 'Apple Symbols',
			'Segoe UI Symbol',
			sans-serif;
		border-radius: 50%;
	}
	.success {
		background: #eef8f0;
		color: #146045;
	}
	.failure {
		background: #fff3ee;
		color: #a63926;
	}
	.success .symbol,
	.failure .symbol {
		color: white;
		font: 700 26px system-ui;
		border: none;
		background: #1d795b;
	}
	.failure .symbol {
		background: #bf4930;
	}
	.notation {
		padding: 16px 20px;
		border-block: 1px solid #e1e8e4;
		background: #fafbfa;
	}
	.label {
		text-transform: uppercase;
		letter-spacing: 1.4px;
		color: #687a74;
		font-size: 11px;
		font-weight: 700;
	}
	.line {
		gap: 2px;
		flex-wrap: wrap;
		margin-top: 8px;
		min-height: 33px;
	}
	.line button {
		min-height: 32px;
		padding: 4px 9px;
		font-size: 16px;
		color: #243632;
	}
	.line .active {
		background: #d4eae1;
		color: #0d6249;
	}
	.number,
	.empty {
		color: #697873;
		font-size: 14px;
	}
	.number {
		margin-right: 4px;
	}
	.number:not(:first-child) {
		margin-left: 8px;
	}
	nav {
		padding: 5px 8px;
		background: #fff;
		border-bottom: 1px solid #e1e8e4;
	}
	nav button {
		flex: 1;
		display: grid;
		place-items: center;
		color: #354c47;
	}
	nav button:last-child {
		border-left: 1px solid #e1e8e4;
		border-radius: 0;
	}
	.actions,
	.info {
		padding: 16px 18px;
	}
	.actions > button {
		width: 100%;
		min-height: 46px;
		font-size: 15px;
	}
	.show,
	.pair button {
		background: #eaf2ee;
	}
	.pair {
		gap: 8px;
		margin-top: 10px;
	}
	.pair button {
		flex: 1;
	}
	button.primary {
		background: #13644f;
		color: white;
	}
	button.primary:hover:not(:disabled) {
		background: #084d3b;
	}
	.links button {
		color: #50645d;
		padding: 0 9px;
	}
	.links .suspend {
		margin-left: auto;
	}
	.links .suspend:hover {
		background: #f8e4db;
		color: #8c3a22;
	}
	.help {
		justify-content: center;
		font-size: 12px;
		color: #566b65;
		gap: 5px;
	}
	kbd {
		font: 600 12px system-ui;
		padding: 2px 5px;
		background: #f8faf9;
		border: 1px solid #cdd9d4;
		border-bottom-width: 2px;
		border-radius: 4px;
	}
	kbd:last-child {
		margin-left: 9px;
	}
	.info {
		font-size: 14px;
	}
	.stats {
		margin: 0 0 10px;
	}
	.tags {
		gap: 6px;
		flex-wrap: wrap;
		margin-bottom: 12px;
	}
	.tags span {
		border-radius: 5px;
		background: #eff3f2;
		padding: 4px 7px;
		text-transform: capitalize;
		font-size: 13px;
	}
	.open-lichess {
		display: none;
	}
	@media (max-width: 760px) {
		.surface {
			margin-left: 0;
		}
		.finished .surface {
			margin-left: 45px;
		}
		.evaluation {
			width: 40px;
		}
		.solving .notation,
		.solving nav,
		.links button,
		.hint,
		.puzzle-id {
			display: none;
		}
		.open-lichess {
			display: inline;
		}
		.workspace {
			grid-template-columns: minmax(0, 1fr);
			width: min(100%, 520px);
			margin: 0 auto 12px;
			gap: 10px;
		}
		aside {
			gap: 4px;
		}
		.panel {
			display: grid;
			grid-template-columns: 1fr auto;
		}
		.feedback,
		.notation,
		nav,
		.actions,
		.meta {
			grid-column: 1/-1;
		}
		.meta {
			padding: 0 12px 0 0;
			font-size: 13px;
		}
		.meta a {
			padding: 12px;
		}
		.feedback {
			min-height: 0;
			padding: 12px 14px;
			gap: 12px;
		}
		.symbol {
			height: 36px;
			flex-basis: 36px;
			font-size: 24px;
		}
		h1 {
			font-size: 19px;
		}
		p {
			font-size: 13px;
			margin-top: 3px;
		}
		.notation {
			padding: 6px 12px;
		}
		.line {
			margin: 0;
		}
		.label,
		.help {
			display: none;
		}
		nav {
			padding: 0 8px;
		}
		.actions {
			padding: 10px 12px;
		}
		.actions > button {
			min-height: 42px;
		}
	}
	@media (min-width: 761px) and (max-height: 640px) {
		.workspace {
			margin: 10px auto;
			width: min(100%, calc(100dvh + 248px));
		}
		.feedback {
			min-height: 0;
			padding: 14px;
		}
		.help {
			display: none;
		}
	}
</style>
