import { applyUciMove } from '$lib/chess';
import {
	createReviewCard,
	deserializeFsrsCard,
	scheduleReview,
	serializeFsrsCard,
	type PersistedFsrsCard
} from '$lib/scheduler';
import type { Activity } from './lichess';

export interface Mistake {
	puzzle: Activity['puzzle'];
	missed: number;
	card: PersistedFsrsCard;
	suspended: boolean;
	attempts: { time: number; solved: boolean }[];
}
export interface Deck {
	account: string;
	revision: number;
	reviewLimit?: number | null;
	synced: number;
	fresh: Record<string, number>;
	cards: Mistake[];
}
export function midnight(now: number) {
	const day = new Date(now);
	day.setHours(0, 0, 0, 0);
	return day.getTime();
}

export function line(puzzle: Activity['puzzle']) {
	let fen = puzzle.fen;
	return puzzle.solution
		.map((move) => {
			const result = applyUciMove(fen, move);
			fen = result.fen;
			return result.san;
		})
		.join(' ');
}

export function merge(deck: Deck, entries: Activity[], now: number) {
	const seen = new Set(deck.cards.map((row) => row.puzzle.id));
	const cards = deck.cards.slice();
	const fresh = Object.fromEntries(
		Object.entries(deck.fresh).filter(([, date]) => date >= midnight(now))
	);
	for (const { date, win, puzzle } of entries) {
		if (
			!/^[a-zA-Z0-9]+$/.test(puzzle.id) ||
			!Number.isFinite(date) ||
			typeof win !== 'boolean'
		)
			throw new Error('Unexpected Lichess activity.');
		if (date >= midnight(now)) fresh[puzzle.id] = date;
		if (win || seen.has(puzzle.id)) continue;
		if (!puzzle.solution.length) throw new Error('Missing puzzle solution.');
		line(puzzle);
		const missed = new Date(date);
		const card = serializeFsrsCard(
			scheduleReview(createReviewCard(missed), 'again', { reviewedAt: missed })
				.card
		);
		cards.push({ puzzle, missed: date, card, suspended: false, attempts: [] });
		seen.add(puzzle.id);
	}
	return { ...deck, cards, fresh, synced: now };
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

export function grade(item: Mistake, solved: boolean, time: number): Mistake {
	const card = serializeFsrsCard(
		scheduleReview(deserializeFsrsCard(item.card), solved ? 'good' : 'again', {
			reviewedAt: new Date(time)
		}).card
	);
	return { ...item, card, attempts: [...item.attempts, { time, solved }] };
}

export const defaultReviewLimit = 30;
export function today(deck: Deck, now: number) {
	const limit = deck.reviewLimit ?? defaultReviewLimit;
	const start = midnight(now);
	const reviewed = (item: Mistake) =>
		(item.attempts.at(-1)?.time ?? 0) >= start;
	const done = deck.cards.filter(reviewed).length;
	const active = deck.cards
		.filter((item) => !item.suspended)
		.sort((a, b) => a.card.due.localeCompare(b.card.due));
	const slots = Math.max(0, limit - done);
	let firstReviews = 0;
	const due = active.filter((item) => Date.parse(item.card.due) <= now);
	const items = due.filter((item) => {
		if (reviewed(item)) return true;
		if (firstReviews >= slots) return false;
		firstReviews++;
		return true;
	});
	const next = active.find(
		(item) =>
			Date.parse(item.card.due) > now && (done < limit || reviewed(item))
	)?.card.due;
	return {
		items,
		firstReviews,
		retries: items.length - firstReviews,
		done,
		next,
		waiting: due.length - items.length,
		fresh: Object.values(deck.fresh).filter((date) => date >= start).length,
		suspended: deck.cards.filter((item) => item.suspended)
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
