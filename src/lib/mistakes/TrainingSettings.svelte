<script lang="ts">
	import { defaults, type Deck } from './local';

	export let deck: Deck;
	export let busy: boolean;
	export let save: (updated: Deck) => void;

	let unlimited = deck.reviewLimit == null;
	let limit = deck.reviewLimit ?? 30;
	let draft = { ...(deck.settings ?? defaults) };
	$: changed =
		(unlimited ? null : limit) !== (deck.reviewLimit ?? null) ||
		(Object.keys(defaults) as (keyof typeof defaults)[]).some(
			(key) => draft[key] !== (deck.settings ?? defaults)[key]
		);

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy || !changed) return;
		save({
			...deck,
			reviewLimit: unlimited ? null : limit,
			settings: { ...draft }
		});
	}
</script>

<form onsubmit={submit}>
	<fieldset disabled={busy}>
		<div class="setting">
			<div>
				<label for="daily-limit">Daily puzzle limit</label>
				<p>
					Reviews come first. New puzzles count toward this limit. Repeats are
					extra.
				</p>
			</div>
			<div class="controls">
				<label class="check"
					><input type="checkbox" bind:checked={unlimited} /> Unlimited</label
				>
				{#if !unlimited}
					<input
						id="daily-limit"
						type="number"
						min="1"
						max={Number.MAX_SAFE_INTEGER}
						required
						bind:value={limit}
					/>
				{/if}
			</div>
		</div>
		<div class="setting">
			<div>
				<label for="new-limit">New rated puzzles per day</label>
				<p>Set to 0 for reviews only.</p>
			</div>
			<input
				id="new-limit"
				type="number"
				min="0"
				max={Number.MAX_SAFE_INTEGER}
				required
				bind:value={draft.newPuzzleLimit}
			/>
		</div>
		<div class="setting">
			<div>
				<label for="retention">Desired retention (%)</label>
				<p>
					Higher recall targets mean more frequent reviews. Applies from the
					next attempt.
				</p>
			</div>
			<input
				id="retention"
				type="number"
				min="1"
				max="99"
				required
				bind:value={draft.retention}
			/>
		</div>
		<div class="setting">
			<div>
				<label for="retirement">Retirement interval (days)</label>
				<p>
					Puzzles leave rotation when their interval exceeds this value. Set to
					0 to keep all intervals active.
				</p>
			</div>
			<input
				id="retirement"
				type="number"
				min="0"
				max={Number.MAX_SAFE_INTEGER}
				required
				bind:value={draft.retirementDays}
			/>
		</div>
		<div class="setting">
			<div>
				<label for="ahead">Learn ahead (minutes)</label>
				<p>
					Offer upcoming repeats when the queue is empty. Set to 0 to wait until
					they’re due.
				</p>
			</div>
			<input
				id="ahead"
				type="number"
				min="0"
				max="1440"
				required
				bind:value={draft.learnAheadMinutes}
			/>
		</div>
		<footer>
			<button
				type="button"
				onclick={() => {
					unlimited = true;
					draft = { ...defaults };
				}}>Restore defaults</button
			>
			<button class="save" disabled={!changed}>Save settings</button>
		</footer>
	</fieldset>
</form>

<style>
	fieldset {
		min-width: 0;
		margin: 14px 0 0;
		padding: 0 22px;
		border: 1px solid #cedad6;
		border-radius: 14px;
		background: white;
	}
	.setting,
	footer,
	.controls,
	.check {
		display: flex;
		align-items: center;
		gap: 14px;
	}
	.setting,
	footer {
		justify-content: space-between;
		padding: 16px 0;
	}
	.setting {
		border-bottom: 1px solid #e2ebe8;
	}
	label {
		font-size: 15px;
		font-weight: 650;
	}
	.check {
		gap: 6px;
		font-size: 14px;
		cursor: pointer;
	}
	p {
		color: #526562;
		font-size: 14px;
		line-height: 1.4;
		margin: 4px 0 0;
		max-width: 34rem;
	}
	input {
		accent-color: #12604e;
	}
	input[type='number'] {
		width: 92px;
		flex-shrink: 0;
		border: 1px solid #b9ccc6;
		border-radius: 7px;
		font: inherit;
		color: inherit;
		padding: 9px;
		text-align: right;
	}
	button {
		border: 0;
		border-radius: 8px;
		padding: 12px 0;
		color: #12604e;
		background: transparent;
		font: inherit;
		font-weight: 650;
		cursor: pointer;
	}
	button.save {
		background: #12604e;
		color: white;
		padding-inline: 16px;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	@media (max-width: 600px) {
		fieldset {
			padding: 0 14px;
		}
		.setting {
			align-items: flex-start;
			gap: 10px;
		}
		.controls {
			flex-direction: column;
			align-items: flex-end;
			gap: 10px;
		}
		input[type='number'] {
			width: 76px;
		}
		p {
			font-size: 13px;
		}
		footer {
			font-size: 14px;
		}
	}
</style>
