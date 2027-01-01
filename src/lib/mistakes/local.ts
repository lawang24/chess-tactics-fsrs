import { State } from 'ts-fsrs';
import { applyUciMove } from '$lib/chess';
import {
	createReviewCard,
	studyDayStart,
	reviewDue,
	retrievability,
	deserializeFsrsCard,
	scheduleReview,
	serializeFsrsCard,
	type PersistedFsrsCard
} from '$lib/scheduler';
import type { Puzzle } from './lichess';

export interface Mistake {
	puzzle: Puzzle;
	missed: number;
	card: PersistedFsrsCard;
	suspended: boolean;
	attempts: { time: number; solved: boolean }[];
}
export const defaults = {
	newPuzzleLimit: 15,
	retention: 90,
	retirementDays: 30,
	learnAheadMinutes: 20
};
export interface Deck {
	settings?: typeof defaults | null;
	account: string;
	revision: number;
	reviewLimit?: number | null;
	synced: number;
	fresh: Record<string, number>;
	cards: Mistake[];
}
export function line(puzzle: Puzzle) {
	let fen = puzzle.fen;
	return puzzle.solution
		.map((move) => {
			const result = applyUciMove(fen, move);
			fen = result.fen;
			return result.san;
		})
		.join(' ');
}

export function recordRated(
	deck: Deck,
	puzzle: Puzzle,
	win: boolean,
	time: number
): Deck {
	const start = studyDayStart(time);
	const fresh = Object.fromEntries(
		Object.entries(deck.fresh).filter(([, date]) => date >= start)
	);
	fresh[puzzle.id] = time;
	const updated = { ...deck, fresh };
	const existing = deck.cards.find((item) => item.puzzle.id === puzzle.id);
	if (win || existing?.suspended || existing?.attempts.length) return updated;
	const item = grade(
		{
			puzzle,
			missed: time,
			suspended: false,
			attempts: [],
			card: serializeFsrsCard(createReviewCard(new Date(time)))
		},
		false,
		time,
		deck.settings?.retention
	);
	return {
		...updated,
		cards: existing
			? deck.cards.map((row) => (row === existing ? item : row))
			: [...deck.cards, item]
	};
}

export function play(
	fen: string,
	move: string,
	solution: string[],
	index: number
) {
	const result = applyUciMove(fen, move);
	if (result.san.endsWith('#')) return { fen: result.fen, solved: true };
	if (move !== solution[index]) return { fen: result.fen, solved: false };
	const reply = solution[index + 1];
	return {
		fen: reply ? applyUciMove(result.fen, reply).fen : result.fen,
		solved: index + 2 >= solution.length ? true : null
	};
}

export function grade(
	item: Mistake,
	solved: boolean,
	time: number,
	retention = defaults.retention
): Mistake {
	const card = serializeFsrsCard(
		scheduleReview(deserializeFsrsCard(item.card), solved ? 'good' : 'again', {
			parameters: { request_retention: retention / 100 },
			reviewedAt: new Date(time)
		}).card
	);
	return { ...item, card, attempts: [...item.attempts, { time, solved }] };
}

export function isRetired(item: Mistake, days = defaults.retirementDays) {
	return days > 0 && item.card.scheduled_days > days;
}

export function today(deck: Deck, now: number, canPlayRated = true) {
	const limit = deck.reviewLimit ?? Infinity;
	const { newPuzzleLimit, retirementDays, learnAheadMinutes } =
		deck.settings ?? defaults;
	const start = studyDayStart(now);
	const played = new Set(
		Object.keys(deck.fresh).filter((id) => deck.fresh[id] >= start)
	);
	const rated = played.size;
	for (const item of deck.cards) {
		if ((item.attempts.at(-1)?.time ?? 0) >= start) played.add(item.puzzle.id);
	}
	// Historical imports without a ChessAnki attempt stay in backups only.
	const active = deck.cards
		.filter(
			(item) =>
				item.attempts.length &&
				!item.suspended &&
				!isRetired(item, retirementDays)
		)
		.map((item) => ({ item, time: reviewDue(item.card) }))
		.sort(
			(a, b) =>
				a.time - b.time || a.item.card.due.localeCompare(b.item.card.due)
		);
	const slots = Math.max(0, limit - played.size);
	let remaining = slots;
	// Stable sorting preserves due order for learning steps and equal recall.
	// Rank before allocating daily slots so the most at-risk reviews fit.
	const due = active
		.filter(({ time }) => time <= now)
		.map(({ item }) => {
			const { state, stability, last_review } = item.card;
			const learning = state === State.Learning || state === State.Relearning;
			const last = last_review
				? Date.parse(last_review)
				: item.attempts.at(-1)!.time;
			return {
				item,
				priority: learning ? -1 : retrievability(stability, last, now)
			};
		})
		.sort((a, b) => a.priority - b.priority)
		.map(({ item }) => item);
	const dueNow = due.filter((item) => {
		if (played.has(item.puzzle.id)) return true;
		if (!remaining) return false;
		remaining--;
		return true;
	});
	const waiting = due.length - dueNow.length;
	const newCount = canPlayRated
		? Math.min(remaining, Math.max(0, newPuzzleLimit - rated))
		: 0;
	// Only offer same-day learning steps once ordinary work is exhausted.
	const cutoff = now + learnAheadMinutes * 60000;
	const items =
		dueNow.length || newCount
			? dueNow
			: active
					.filter(({ item, time }) => {
						return (
							(item.card.state === State.Learning ||
								item.card.state === State.Relearning) &&
							(item.attempts.at(-1)?.time ?? 0) >= start &&
							time > now &&
							time <= cutoff &&
							studyDayStart(time) === start
						);
					})
					.map(({ item }) => item);
	const next = active.find(
		({ item, time }) => time > now && (slots > 0 || played.has(item.puzzle.id))
	)?.time;
	return {
		activeCount: active.length,
		items,
		early: items.length > 0 && !dueNow.length,
		rated,
		newCount,
		repeats: items.filter((item) => played.has(item.puzzle.id)).length,
		done: played.size,
		next,
		waiting,
		suspended: deck.cards.filter(
			(item) => item.suspended && !isRetired(item, retirementDays)
		)
	};
}

export function restore(deck: Deck, text: string): Deck {
	const backup = JSON.parse(text);
	if (
		backup.format !== 1 ||
		backup.account !== deck.account ||
		!Array.isArray(backup.cards)
	)
		throw new Error('Choose a backup for this Lichess account.');
	const cards = new Map(deck.cards.map((item) => [item.puzzle.id, item]));
	for (const item of backup.cards) {
		if (
			!/^[a-zA-Z0-9]+$/.test(item.puzzle.id) ||
			typeof item.puzzle.lastMove !== 'string' ||
			!Array.isArray(item.puzzle.solution) ||
			!item.puzzle.solution.length ||
			!Array.isArray(item.puzzle.themes) ||
			!Array.isArray(item.attempts) ||
			typeof item.suspended !== 'boolean' ||
			typeof item.card.due !== 'string' ||
			![
				item.card.state,
				item.card.reps,
				item.card.stability,
				item.card.difficulty,
				Date.parse(item.card.due)
			].every(Number.isFinite)
		)
			throw new Error('Invalid backup.');
		line(item.puzzle);
		const local = cards.get(item.puzzle.id);
		if (!local || (!local.attempts.length && !local.suspended)) {
			cards.set(item.puzzle.id, item);
		}
	}
	return { ...deck, cards: [...cards.values()] };
}
