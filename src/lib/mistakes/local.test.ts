import { State } from 'ts-fsrs';
import { describe, expect, it } from 'vitest';
import {
	defaults,
	recordRated,
	today,
	play,
	grade,
	restore,
	type Deck
} from './local';

const now = Date.parse('2026-06-15T16:00:00Z');
const empty: Deck = {
	account: 'player',
	cards: [],
	revision: 0,
	synced: 0,
	fresh: {}
};
const puzzle = {
	id: '1XuvU',
	rating: 2187,
	plays: 26463,
	solution: ['e3h3', 'c4d3', 'h3d3'],
	themes: ['crushing'],
	fen: 'r4r2/1pp2p1k/p2p3p/b2n1P2/2qP2Q1/2P1R3/P4PPP/2R4K w - - 1 1',
	lastMove: 'f4d5'
};
const yesterday = now - 86400000;
const missed = recordRated(empty, puzzle, false, yesterday);
describe('training deck', () => {
	it('prioritizes learning, then lowest recall before applying the daily limit', () => {
		const review = (
			id: string,
			daysAgo: number,
			stability: number,
			interval: number
		) => {
			const time = now - daysAgo * 86400000;
			const item = recordRated(empty, { ...puzzle, id }, false, time).cards[0];
			Object.assign(item.card, {
				state: State.Review,
				stability,
				scheduled_days: interval,
				due: new Date(time + interval * 86400000).toISOString()
			});
			return item;
		};
		const easy = review('easy', 12, 10, 10);
		const weak = review('weak', 2, 1, 1);
		const tied = review('tied', 4, 2, 2);
		const future = review('future', 1, 0.2, 2);
		const learning = recordRated(
			empty,
			{ ...puzzle, id: 'learning' },
			false,
			now - 120000
		).cards[0];
		const relearning = recordRated(
			empty,
			{ ...puzzle, id: 'relearning' },
			false,
			yesterday
		).cards[0];
		relearning.card.state = State.Relearning;
		const deck = {
			...empty,
			cards: [easy, weak, future, learning, tied, relearning]
		};
		const snapshot = structuredClone(deck);
		expect(today(deck, now).items).toEqual([
			relearning,
			learning,
			tied,
			weak,
			easy
		]);
		expect(today({ ...deck, reviewLimit: 4 }, now)).toMatchObject({
			items: [relearning, learning, tied, weak],
			repeats: 1,
			waiting: 1,
			newCount: 0
		});
		expect(deck).toEqual(snapshot);
	});
	it('allows unlimited reviews while capping new puzzles separately', () => {
		const cards = Array.from({ length: 40 }, (_, i) => ({
			...missed.cards[0],
			puzzle: { ...puzzle, id: String(i) }
		}));
		const deck = {
			...empty,
			cards,
			settings: { ...defaults, newPuzzleLimit: 3 }
		};
		expect(today(deck, now)).toMatchObject({ waiting: 0, newCount: 3 });
		expect(today(deck, now).items).toHaveLength(40);
	});
	it('applies retirement and learn-ahead settings without changing card data', () => {
		const settings = { ...defaults, newPuzzleLimit: 0, learnAheadMinutes: 0 };
		const deck = recordRated({ ...empty, settings }, puzzle, false, now);
		expect(today(deck, now).items).toEqual([]);
		expect(today(deck, now + 60000).items).toHaveLength(1);
		expect(
			today({ ...deck, settings: { ...settings, learnAheadMinutes: 1 } }, now)
				.early
		).toBe(true);
		const item = deck.cards[0];
		item.card.scheduled_days = 45;
		expect(today(deck, now).activeCount).toBe(0);
		for (const retirementDays of [0, 45])
			expect(
				today({ ...deck, settings: { ...settings, retirementDays } }, now)
					.activeCount
			).toBe(1);
	});
	it('uses desired retention when scheduling the next long-term review', () => {
		const item = grade(missed.cards[0], true, yesterday + 60000);
		const next = grade(item, true, yesterday + 660000);
		expect(grade(next, true, now, 80).card.scheduled_days).toBeGreaterThan(
			grade(next, true, now, 95).card.scheduled_days
		);
	});
	it('counts rated wins without scheduling them and schedules misses once', () => {
		const win = recordRated(empty, puzzle, true, now);
		expect(win.cards).toHaveLength(0);
		expect(today(win, now)).toMatchObject({ rated: 1, done: 1, newCount: 14 });
		const loss = recordRated(empty, puzzle, false, now);
		expect(loss.cards[0].card.reps).toBe(1);
		expect(today(loss, now)).toMatchObject({ items: [], rated: 1, done: 1 });
		const later = now + 60000;
		expect(today(loss, later)).toMatchObject({
			items: loss.cards,
			repeats: 1,
			done: 1
		});
		const reviewed = { ...loss, cards: [grade(loss.cards[0], true, later)] };
		expect(today(reviewed, later).done).toBe(1);
		expect(today(reviewed, now + 86400000)).toMatchObject({
			rated: 0,
			done: 0
		});
	});
	it('reserves slots for due reviews before applying the rated cap', () => {
		const deck = { ...empty, cards: [...empty.cards], reviewLimit: 20 };
		expect(today(deck, now).newCount).toBe(15);
		for (let i = 0; i < 21; i++)
			deck.cards.push({
				...missed.cards[0],
				puzzle: { ...puzzle, id: String(i) }
			});
		expect(
			today({ ...deck, cards: deck.cards.slice(0, 8) }, now)
		).toMatchObject({ newCount: 12, waiting: 0 });
		const queue = today(deck, now);
		expect(queue.items).toHaveLength(20);
		expect(queue).toMatchObject({ newCount: 0, waiting: 1 });
		const full = recordRated({ ...empty, reviewLimit: 1 }, puzzle, false, now);
		expect(today(full, now + 60000)).toMatchObject({ newCount: 0, repeats: 1 });
	});
	it('offers only today’s short-term repeats within 20 minutes after other work', () => {
		const time = new Date(2026, 5, 15, 12).getTime();
		const deck = recordRated({ ...empty, reviewLimit: 1 }, puzzle, false, time);
		const item = deck.cards[0];
		item.card.due = new Date(time + 20 * 60000).toISOString();
		const backlog = { ...missed.cards[0], puzzle: { ...puzzle, id: 'older' } };
		deck.cards.push(backlog);
		expect(today(deck, time)).toMatchObject({
			early: true,
			items: [item],
			done: 1,
			waiting: 1,
			repeats: 1
		});
		expect(today({ ...deck, reviewLimit: 2 }, time).items).toEqual([backlog]);
		item.card.state = State.Relearning;
		expect(today(deck, time).early).toBe(true);
		item.card.state = State.Review;
		expect(today(deck, time).items).toEqual([]);
		item.card.state = State.Learning;
		item.card.due = new Date(time + 20 * 60000 + 1).toISOString();
		expect(today(deck, time).items).toEqual([]);
		expect(today(deck, time + 1).early).toBe(true);
		expect(today(deck, Date.parse(item.card.due)).early).toBe(false);
	});
	it('respects available rated puzzles and the local day boundary', () => {
		const time = new Date(2026, 5, 15, 3, 50).getTime();
		const deck = recordRated(empty, puzzle, false, time);
		expect(today(deck, time).items).toEqual([]);
		expect(today(deck, time, false).early).toBe(true);
		deck.cards[0].card.due = new Date(time + 10 * 60000).toISOString();
		expect(today(deck, time, false).items).toEqual([]);
	});
	it('resets both counts and releases old timestamp-based reviews at 4 AM', () => {
		const late = new Date(2026, 11, 28, 22).getTime();
		const boundary = new Date(2026, 11, 29, 4).getTime();
		const deck = recordRated({ ...empty, reviewLimit: 2 }, puzzle, false, late);
		const card = deck.cards[0].card;
		card.state = State.Review;
		card.scheduled_days = 1;
		card.due = new Date(late + 86400000).toISOString();
		const overnight = recordRated(
			deck,
			{ ...puzzle, id: 'second' },
			true,
			boundary - 60000
		);
		expect(today(deck, boundary - 1)).toMatchObject({
			done: 1,
			rated: 1,
			items: [],
			next: boundary
		});
		expect(today(overnight, boundary - 1)).toMatchObject({
			done: 2,
			rated: 2,
			items: []
		});
		expect(today(overnight, boundary)).toMatchObject({
			done: 0,
			rated: 0,
			items: deck.cards,
			newCount: 1
		});
		expect(card.due).toBe(new Date(late + 86400000).toISOString());
	});
	it('excludes unreviewed imports and preserves suspension and backup history', () => {
		const old = { ...missed, cards: [{ ...missed.cards[0], attempts: [] }] };
		expect(today(old, now).activeCount).toBe(0);
		expect(recordRated(old, puzzle, false, now).cards).toHaveLength(1);
		const suspended = {
			...missed,
			cards: [{ ...missed.cards[0], suspended: true }]
		};
		expect(recordRated(suspended, puzzle, false, now).cards).toEqual(
			suspended.cards
		);
		expect(today(suspended, now).items).toHaveLength(0);
		const backup = JSON.stringify({ ...suspended, format: 1 });
		expect(restore(old, backup).cards).toEqual(suspended.cards);
		expect(restore(missed, backup)).toEqual(missed);
		expect(() => restore({ ...empty, account: 'other' }, backup)).toThrow();
	});
	it('automatically responds and grades an activity solution', () => {
		const result = play(puzzle.fen, 'e3h3', puzzle.solution, 0);
		expect(result.solved).toBeNull();
		expect(play(result.fen, 'h3d3', puzzle.solution, 2).solved).toBe(true);
		expect(play(puzzle.fen, 'e3e2', puzzle.solution, 0).solved).toBe(false);
	});
	it('keeps 30-day intervals active and retires longer ones even after sync', () => {
		const deck = recordRated(empty, puzzle, false, yesterday);
		const item = deck.cards[0];
		item.card.scheduled_days = 30;
		expect(today(deck, now).items).toEqual([item]);
		item.card.scheduled_days = 31;
		item.attempts.push({ time: now, solved: true });
		item.card.due = new Date(now + 31 * 86400000).toISOString();
		expect(today(deck, now)).toMatchObject({
			activeCount: 0,
			done: 1,
			next: undefined,
			suspended: []
		});
		const later = now + 32 * 86400000;
		const synced = recordRated(deck, puzzle, false, later);
		expect(synced.cards).toEqual([item]);
		expect(today(synced, later).items).toEqual([]);
	});
});
