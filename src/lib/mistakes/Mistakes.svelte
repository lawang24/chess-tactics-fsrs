<script lang="ts">
	import { cooldown } from './rateLimit';
	import { onMount } from 'svelte';
	import PuzzleReview from './PuzzleReview.svelte';
	import {
		batch,
		position,
		type Activity,
		activity,
		authorize,
		SessionExpired,
		connect,
		disconnect
	} from './lichess';
	import { browserDeck, load, save } from './storage';
	import {
		merge,
		grade,
		today,
		defaultReviewLimit,
		restore,
		type Deck,
		type Mistake
	} from './local';

	let deck: Deck | null = null;
	let limit = defaultReviewLimit;
	let draftLimit: number | undefined = limit;

	function reviewLimitKey(account: string) {
		return 'chessanki:reviewLimit:' + account;
	}

	function saveLimit(event: SubmitEvent) {
		event.preventDefault();
		if (
			!deck ||
			!draftLimit ||
			!Number.isSafeInteger(draftLimit) ||
			draftLimit < 1
		)
			return;
		try {
			localStorage.setItem(reviewLimitKey(deck.account), String(draftLimit));
			limit = draftLimit;
		} catch {
			error = 'Could not save the review limit in this browser.';
		}
	}

	let legacy: Deck | undefined;
	let session: Awaited<ReturnType<typeof authorize>> = null;
	let now = Date.now();
	let busy = false;
	let error = '';
	let message = '';
	let undo = '';
	let screen: 'home' | 'board' | 'suspended' = 'home';
	let current: Mistake | null = null;
	let fresh: Activity['puzzle'] | null = null;
	let queued: Awaited<ReturnType<typeof batch>>['puzzles'][number] | undefined;
	let rating: number | undefined;
	let difficulty = 'normal';
	let angle = 'mix';
	let sessionIndex = 0;
	let lastSync = 0;
	let until = 0;
	let retrySync = false;
	$: remaining = Math.max(0, Math.ceil((until - now) / 1000));
	function paused() {
		const limit = cooldown();
		if (!limit) return false;
		until = limit.until;
		error ||= limit.message;
		return true;
	}
	$: summary = deck ? today(deck, now, limit) : null;

	function resetSession() {
		session = null;
		deck = null;
		legacy = undefined;
		current = fresh = null;
		queued = rating = undefined;
		message = undo = '';
		screen = 'home';
	}
	async function run(task: () => Promise<void>, allowDuringCooldown = false) {
		if (busy || (!allowDuringCooldown && paused())) return;
		busy = true;
		error = '';
		try {
			await task();
		} catch (e) {
			if (
				e instanceof SessionExpired ||
				(e instanceof Error && e.cause instanceof SessionExpired)
			)
				resetSession();
			error = e instanceof Error ? e.message : 'Could not complete the action.';
		} finally {
			busy = false;
			paused();
			now = Date.now();
		}
	}

	async function persist(next: Deck) {
		if (!session || !deck) throw new Error('Please reconnect.');
		deck = await save(session.account, deck, next);
	}
	async function sync() {
		if (!session) return;
		if (!deck) {
			deck = await load(session.account);
			limit = defaultReviewLimit;
			try {
				const saved = Number(
					localStorage.getItem(reviewLimitKey(deck.account))
				);
				if (Number.isSafeInteger(saved) && saved > 0) limit = saved;
			} catch {
				// Storage may be disabled in this browser.
			}
			draftLimit = limit;
			legacy = await browserDeck(deck.account).catch(() => undefined);
		} else deck = await load(session.account);
		lastSync = Date.now();
		const activities = await activity(
			session.account,
			deck.synced ? deck.synced - 60000 : 0
		);
		const updated = merge(deck, activities, lastSync);
		const added = updated.cards.length - deck.cards.length;
		if (
			activities.length ||
			!deck.synced ||
			Object.keys(updated.fresh).length !== Object.keys(deck.fresh).length
		) {
			await persist(updated);
		} else {
			// Keep the new cursor in memory until the next deck write.
			deck = updated;
		}
		message = added
			? 'Imported ' +
				added +
				' missed ' +
				(added === 1 ? 'puzzle.' : 'puzzles.')
			: 'Up to date.';
	}

	async function initialize() {
		session = await authorize();
		await sync();
	}

	onMount(() => {
		void run(initialize).then(() => {
			retrySync = !!until;
		});
		function preventLoss(e: BeforeUnloadEvent) {
			if (busy && screen === 'board') e.preventDefault();
		}
		window.addEventListener('beforeunload', preventLoss);
		const timer = setInterval(() => {
			now = Date.now();
			if (until && now >= until) {
				until = 0;
				if (retrySync && screen === 'home') {
					retrySync = false;
					void run(initialize);
				}
			}
		}, 1000);
		function focus() {
			now = Date.now();
			if (screen === 'home' && session && now - lastSync >= 60000)
				void run(sync);
		}
		window.addEventListener('focus', focus);
		return () => {
			clearInterval(timer);
			window.removeEventListener('beforeunload', preventLoss);
			window.removeEventListener('focus', focus);
		};
	});

	function startFresh() {
		void run(async () => {
			if (!session) return;
			if (!queued) {
				const data = await batch(session.account, angle, difficulty);
				rating = data.glicko?.rating;
				queued = data.puzzles[0];
			}
			const entry = queued;
			queued = undefined;
			if (!entry)
				throw new Error('No puzzles available. Try a different theme.');
			fresh = position(entry);
			sessionIndex++;
			screen = 'board';
			message = undo = '';
		});
	}

	async function recordFresh(win: boolean) {
		let confirmed = false;
		await run(async () => {
			if (!session || !deck || !fresh) return;
			const puzzle = fresh;
			const date = Date.now();
			try {
				const data = await batch(session.account, angle, difficulty, {
					id: puzzle.id,
					win
				});
				confirmed = true;
				rating = data.glicko?.rating;
				queued = data.puzzles?.[0];
			} catch (e) {
				// A lost response may still have changed the rating. Never replay the POST.
				home();
				throw new Error(
					(e instanceof Error ? e.message : '') +
						' Result unconfirmed. Sync before playing again.',
					{ cause: e }
				);
			}
			try {
				const updated = merge(deck, [{ puzzle, date, win }], date);
				// This result says nothing about activity on other devices.
				await persist({ ...updated, synced: deck.synced });
			} catch (e) {
				if (e instanceof SessionExpired) throw e;
				throw new Error(
					'Lichess recorded the result. Return to Today and sync to update your deck.',
					{ cause: e }
				);
			}
		});
		return confirmed;
	}

	function start() {
		if (!deck) return;
		const next = today(deck, Date.now(), limit).items[0];
		if (!next) {
			home();
			return;
		}
		screen = 'board';
		current = next;
		sessionIndex++;
		message = '';
	}
	function home() {
		screen = 'home';
		current = null;
		fresh = null;
		queued = undefined;
		error = '';
		now = Date.now();
		message = '';
	}
	async function update(item: Mistake) {
		if (!deck) return;
		await persist({
			...deck,
			cards: deck.cards.map((c) => (c.puzzle.id === item.puzzle.id ? item : c))
		});
	}
	function toggle(item: Mistake) {
		void run(async () => {
			const suspended = !item.suspended;
			await update({ ...item, suspended });
			undo = suspended ? item.puzzle.id : '';
			if (screen === 'board') start();
			message = suspended ? '' : 'Restored #' + item.puzzle.id + '.';
		});
	}
	function undoSuspend() {
		const row = summary?.suspended.find((c) => c.puzzle.id === undo);
		if (row) toggle(row);
	}

	async function record(solved: boolean) {
		let saved = false;
		await run(async () => {
			if (!current) return;
			const updated = grade(current, solved, Date.now());
			await update(updated);
			current = updated;
			saved = true;
		});
		return saved;
	}
	function exportDeck() {
		if (!deck) return;
		const a = document.createElement('a');
		a.href = URL.createObjectURL(
			new Blob(
				[
					JSON.stringify({
						format: 1,
						account: deck.account,
						cards: deck.cards
					})
				],
				{ type: 'application/json' }
			)
		);
		a.download = 'chessanki-mistakes-' + deck.account + '.json';
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 1000);
	}
	function importDeck(file: File | undefined) {
		void run(async () => {
			if (!deck || !file) return;
			const restored = restore(deck, await file.text());

			await persist(restored);
			message = 'Backup merged. Existing reviews and suspensions kept.';
		});
	}
	function time(value: string | number) {
		return new Date(value).toLocaleString(undefined, {
			month: 'short',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit'
		});
	}
</script>

<div class="review" class:playing={screen === 'board'}>
	<header>
		<button class="brand" disabled={busy} onclick={home}
			>♞ &nbsp; ChessAnki</button
		>
		{#if fresh && summary}
			<div class="progress">
				<span>Rated{rating ? ' · ' + rating : ''}</span><strong
					>{summary.fresh} / 15 played</strong
				>
			</div>
		{:else if screen === 'board' && summary}
			{#if current}
				<button
					class="suspend"
					disabled={busy}
					onclick={() => current && toggle(current)}>Suspend puzzle</button
				>
			{/if}
			<div class="progress desktop-progress">
				<span>{summary.done} reviewed today</span>
				<strong>{summary.items.length} due</strong>
			</div>
		{/if}
	</header>
	{#if screen === 'board' && current && summary}
		<div class="daily-counts" aria-live="polite">
			<div>
				<strong>{summary.done} reviewed today</strong><span
					>Distinct puzzles</span
				>
			</div>
			<div>
				<strong>{summary.items.length} due now</strong><span
					>{summary.firstReviews} first {summary.firstReviews === 1
						? 'review'
						: 'reviews'} · {summary.retries}
					{summary.retries === 1 ? 'retry' : 'retries'}</span
				>
			</div>
		</div>
	{/if}
	{#if error}<div class="notice" role="alert">
			{error}
			{#if remaining}
				{retrySync ? 'Retrying sync in' : 'Try again in'} {remaining}s.
			{:else if error.toLowerCase().includes('reconnect')}
				<button onclick={() => void run(connect)}>Reconnect</button>
			{/if}
		</div>{/if}
	{#if undo}<div class="notice" role="status">
			Suspended #{undo}.
			<button disabled={busy} onclick={undoSuspend}>Undo</button>
		</div>{/if}
	{#if message}<p role="status">{message}</p>{/if}
	{#if !deck || !summary}
		<section>
			<small>Personal tactics deck</small>
			<h1 id="page-title">Learn from your misses.</h1>
			<p>
				Solve rated Lichess puzzles here. FSRS brings missed positions back for
				review.
			</p>
			<button
				class="primary"
				disabled={busy || !!remaining}
				onclick={() => void run(session ? sync : connect)}
				>{busy
					? 'Connecting…'
					: session
						? 'Retry loading deck'
						: 'Connect Lichess →'}</button
			>
			<p>
				Puzzle read and write access lets us sync attempts and submit rated
				results. The first sync checks your latest 100 attempts. Reviews are
				saved online and never affect your rating.
			</p>
		</section>
	{:else if screen === 'home'}
		<main>
			<div class="row training-heading">
				<div>
					<small
						>{deck.account} · {deck.synced
							? 'Synced ' + time(deck.synced)
							: 'Not synced'}</small
					>
					<h1 id="page-title">Today’s training</h1>
				</div>
				{#if session}<button
						disabled={busy || !!remaining}
						onclick={() => void run(sync)}
						>{busy ? 'Syncing…' : 'Sync now'}</button
					>
				{:else}<button disabled={busy} onclick={() => void run(connect)}
						>Connect Lichess</button
					>{/if}
			</div>
			<div class="cards">
				<section>
					<small>01 / FSRS reviews</small>
					<h2>{summary.done} / {limit} <span>reviewed today</span></h2>
					<progress
						class="daily"
						aria-label="Puzzles reviewed today"
						max={limit}
						value={summary.done}
					></progress>
					<div class="queue">
						{#if summary.items.length}
							<h3>
								{summary.items.length}
								{summary.items.length === 1 ? 'puzzle' : 'puzzles'} ready now
							</h3>
							<p>
								{#if summary.firstReviews}
									{summary.firstReviews} first {summary.firstReviews === 1
										? 'review'
										: 'reviews'} today
								{/if}
								{#if summary.firstReviews && summary.retries}
									·
								{/if}
								{#if summary.retries}
									{summary.retries}
									{summary.retries === 1 ? 'retry' : 'retries'}
								{/if}
							</p>
						{:else}
							<h3>Caught up for now.</h3>
							{#if summary.next}<p>Next review {time(summary.next)}</p>{/if}
						{/if}
					</div>
					{#if summary.waiting}
						<p class="waiting">
							{summary.waiting} more {summary.waiting === 1
								? 'puzzle'
								: 'puzzles'} beyond today’s limit.
						</p>
					{/if}
					<button
						class="primary"
						disabled={busy || !!remaining || !summary.items.length}
						onclick={start}>Review mistakes →</button
					>
				</section>
				<section>
					<small>02 / Fresh puzzles</small>
					<h2>{summary.fresh} / 15 played</h2>
					<progress max="15" value={summary.fresh}></progress>
					<p>
						Your first wrong move or showing the solution counts as a rated
						loss. Misses join your review deck.
					</p>
					<div class="filters">
						<label
							>Theme<select disabled={busy} bind:value={angle}>
								<option value="mix">Mixed</option>
								<option value="fork">Fork</option>
								<option value="pin">Pin</option>
								<option value="mate">Checkmate</option>
								<option value="endgame">Endgame</option>
								<option value="middlegame">Middlegame</option>
							</select></label
						>
						<label
							>Difficulty<select disabled={busy} bind:value={difficulty}>
								{#each ['easiest', 'easier', 'normal', 'harder', 'hardest'] as level (level)}
									<option value={level}
										>{level[0].toUpperCase() + level.slice(1)}</option
									>
								{/each}
							</select></label
						>
					</div>
					{#if session?.canWrite}
						<button
							class="primary"
							disabled={busy || !!remaining}
							onclick={startFresh}>Play rated puzzles →</button
						>
					{:else}
						<button
							class="primary"
							disabled={busy}
							onclick={() => void run(connect)}
							>Reconnect for rated puzzles →</button
						>
					{/if}
				</section>
			</div>
			<div class="row">
				<b
					>{deck.cards.length - summary.suspended.length} active {deck.cards
						.length -
						summary.suspended.length ===
					1
						? 'mistake'
						: 'mistakes'}</b
				><button disabled={busy} onclick={() => (screen = 'suspended')}
					>Suspended ({summary.suspended.length})</button
				>
			</div>
			<details>
				<summary>Settings</summary>
				<p id="limit-help">
					Choose how many distinct puzzles to review each day. Same-day retries
					don’t count toward the limit. Saved for this account in this browser.
				</p>
				<form class="filters" onsubmit={saveLimit}>
					<label
						>Daily review limit
						<input
							type="number"
							min="1"
							max={Number.MAX_SAFE_INTEGER}
							required
							bind:value={draftLimit}
							aria-describedby="limit-help"
						/>
					</label>
					<button class="primary" disabled={draftLimit === limit}
						>Save limit</button
					>
				</form>
			</details>
			<details>
				<summary>Deck &amp; backup</summary>
				<p>
					Your deck is saved online. Import restores missing and unreviewed
					puzzles for this account. It keeps existing grades and suspensions.
				</p>
				{#if legacy?.cards.length}
					<button
						disabled={busy}
						onclick={() =>
							void run(async () => {
								if (!legacy || !deck) return;
								await persist(
									restore(deck, JSON.stringify({ ...legacy, format: 1 }))
								);
								legacy = undefined;
								message =
									'Browser deck merged. Existing reviews and suspensions kept.';
							})}>Import browser deck ({legacy.cards.length})</button
					>
				{/if}
				<button onclick={exportDeck}>Export JSON</button>
				<input
					type="file"
					accept=".json"
					aria-label="Import backup"
					hidden
					id="backup"
					onchange={(e) => {
						importDeck(e.currentTarget.files?.[0]);
						e.currentTarget.value = '';
					}}
				/>
				<button
					disabled={busy}
					onclick={() => document.getElementById('backup')?.click()}
					>Import backup</button
				>
				<button
					disabled={busy}
					onclick={() =>
						void run(async () => {
							await disconnect();
							resetSession();
						}, true)}>Disconnect</button
				>
			</details>
		</main>
	{:else if screen === 'suspended'}
		<main>
			<button onclick={home}>← Today</button>
			<h1 id="page-title">Suspended puzzles</h1>
			<p>
				These stay out of the queue, even after sync. Restore keeps your
				original schedule.
			</p>
			{#each summary.suspended as item (item.puzzle.id)}
				<div class="row">
					<div>
						<a
							href={'https://lichess.org/training/' + item.puzzle.id}
							target="_blank"
							rel="noreferrer">#{item.puzzle.id} ↗</a
						>
						· {item.puzzle.rating}
						<p>{item.puzzle.themes.join(' · ')}</p>
					</div>
					<button disabled={busy} onclick={() => toggle(item)}>Restore</button>
				</div>
			{:else}<p>No suspended puzzles.</p>{/each}
		</main>
	{:else if current || fresh}
		<div class="puzzle">
			{#key sessionIndex}
				<PuzzleReview
					item={current}
					puzzle={fresh ?? current!.puzzle}
					{busy}
					record={fresh ? recordFresh : record}
					hasNext={Boolean(fresh || summary?.items.length)}
					onNext={fresh ? startFresh : start}
					onHome={home}
					onSuspend={() => current && toggle(current)}
				/>
			{/key}
		</div>
	{/if}
</div>

<style>
	.review {
		max-width: 1100px;
		margin: auto;
		padding: 0 24px 40px;
		color: #182d2a;
	}
	header,
	.row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		padding: 20px 0;
		border-bottom: 1px solid #cedad6;
	}
	main {
		max-width: 850px;
		margin: 36px auto;
	}
	.playing {
		max-width: 1190px;
	}
	.playing header {
		padding: 14px 0;
	}
	.progress {
		display: flex;
		gap: 14px;
		align-items: center;
		font-size: 14px;
	}
	.progress strong {
		color: #0f5e4d;
	}
	.cards {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 18px;
		margin: 22px 0;
	}
	section {
		background: #fff;
		border-radius: 16px;
		border: 1px solid #d2ddda;
		padding: 26px;
		display: flex;
		flex-direction: column;
		gap: 16px;
		box-shadow: 0 8px 22px #123b3210;
	}
	.review > section {
		margin: 10vh auto;
		max-width: 530px;
		padding: 38px;
	}
	small {
		font-size: 12px;
		letter-spacing: 1px;
		text-transform: uppercase;
		font-weight: 650;
		color: #506961;
	}
	h1,
	h2 {
		margin: 0;
		line-height: 1.15;
		letter-spacing: -1px;
		font-size: clamp(26px, 4vw, 38px);
	}
	h1 {
		margin-top: 10px;
	}
	p {
		color: #526562;
		line-height: 1.55;
		margin: 10px 0;
		font-size: 15px;
	}
	section p {
		margin: 0;
	}
	a,
	summary {
		color: #185e51;
		font-weight: 600;
		cursor: pointer;
	}
	details {
		padding-top: 20px;
	}
	progress {
		width: 100%;
		height: 10px;
		accent-color: #147864;
	}
	h2 span {
		color: inherit;
		font-size: clamp(16px, 4vw, 20px);
		letter-spacing: -0.5px;
		white-space: nowrap;
	}
	.daily {
		appearance: none;
		height: 7px;
		border: 0;
		border-radius: 5px;
		overflow: hidden;
		background: #e2ebe8;
	}
	.daily::-webkit-progress-bar {
		background: #e2ebe8;
	}
	.daily::-webkit-progress-value {
		background: #1a7965;
	}
	.daily::-moz-progress-bar {
		background: #1a7965;
	}
	.queue h3 {
		margin: 10px 0 6px;
		font-size: 19px;
		letter-spacing: -0.35px;
	}
	.waiting {
		border-top: 1px solid #e1e8e4;
		padding-top: 14px;
		font-size: 14px;
	}
	.filters {
		display: flex;
		gap: 12px;
		flex-wrap: wrap;
		margin-bottom: 16px;
	}
	.filters label {
		display: grid;
		gap: 4px;
		font-size: 14px;
		flex: 1;
	}
	form input {
		width: 10rem;
	}
	form.filters label {
		flex: none;
	}
	form input,
	select {
		font: inherit;
		color: inherit;
		background: white;
		border: 1px solid #cedad6;
		border-radius: 6px;
		padding: 8px;
	}
	button {
		background: #dcebe6;
		color: #144c41;
		padding: 12px 16px;
		border: none;
		border-radius: 9px;
		font: inherit;
		font-weight: 650;
		cursor: pointer;
		text-align: center;
		text-decoration: none;
	}
	.cards .filters {
		display: flex;
		gap: 12px;
		flex-wrap: wrap;
		margin-bottom: 16px;
	}
	.filters label {
		display: grid;
		gap: 4px;
		font-size: 14px;
		flex: 1;
	}
	select {
		font: inherit;
		color: inherit;
		background: white;
		border: 1px solid #cedad6;
		border-radius: 6px;
		padding: 8px;
	}
	button {
		margin-top: auto;
	}
	button:hover {
		filter: brightness(0.95);
	}
	button:disabled {
		opacity: 0.55;
		cursor: default;
	}
	.primary {
		background: #12604e;
		color: white;
	}
	.brand {
		padding: 0;
		font-size: 19px;
		background: none;
	}
	span {
		color: #657a73;
	}
	.notice {
		padding: 12px 18px;
		background: #fff2cd;
		border-radius: 10px;
		margin-top: 12px;
	}
	.suspend,
	.daily-counts {
		display: none;
	}
	@media (max-width: 760px) {
		.puzzle {
			margin-inline: -12px;
		}
		.desktop-progress {
			display: none;
		}
		.playing header {
			padding: 0;
		}
		.playing .brand,
		.suspend {
			display: block;
			min-height: 44px;
			margin: 0;
		}
		.playing .brand {
			font-size: 17px;
		}
		.suspend {
			background: none;
			color: #80432d;
			font-size: 14px;
			padding: 0;
		}
		.daily-counts {
			display: flex;
			justify-content: space-between;
			gap: 8px;
			padding: 10px 12px;
			margin: 0 -12px;
			background: #eaf4ef;
			color: #115c4a;
			font-size: 14px;
		}
		.daily-counts div:last-child {
			text-align: right;
		}
		.daily-counts span {
			display: block;
			font-size: 12px;
			color: #476057;
			margin-top: 2px;
		}
		.review {
			padding: 0 12px 20px;
		}
		.cards {
			grid-template-columns: 1fr;
		}
		.progress {
			gap: 8px;
			font-size: 12px;
		}
		main {
			margin: 10px auto;
		}
		section {
			padding: 18px;
		}
		.brand {
			font-size: 14px;
		}
		.row:not(.training-heading) {
			flex-wrap: wrap;
		}
		.training-heading button {
			white-space: nowrap;
			font-size: 14px;
			padding: 12px;
		}
		.training-heading small {
			overflow-wrap: anywhere;
		}
	}
</style>
