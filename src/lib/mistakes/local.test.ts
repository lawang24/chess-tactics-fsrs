import { describe, expect, it } from 'vitest';
import { merge, today, play, grade, restore, type Deck } from './local';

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
const entry = { puzzle, date: now - 3600000, win: false };
describe('mistake deck', () => {
	it('only adds losses and preserves vetoes, progress and metadata during sync', () => {
		const deck = merge(
			empty,
			[entry, { ...entry, puzzle: { ...puzzle, id: 'won' }, win: true }],
			now
		);
		expect(deck.cards).toHaveLength(1);
		expect(today(deck, now).fresh).toBe(2);
		const card = grade(deck.cards[0], true, now);
		deck.cards[0] = { ...card, suspended: true };
		const again = merge(deck, [entry], now);
		expect(again.cards).toEqual(deck.cards);
		expect(today(again, now + 86400000).items).toHaveLength(0);
		expect(
			restore(empty, JSON.stringify({ ...again, format: 1 })).cards
		).toEqual(deck.cards);
	});
	it('recovers suspended history over a fresh import but preserves local reviews', () => {
		const deck = merge(empty, [entry], now);
		const backup = JSON.stringify({
			format: 1,
			account: deck.account,
			cards: [{ ...grade(deck.cards[0], true, now), suspended: true }]
		});
		const recovered = restore(deck, backup);
		expect(recovered.cards[0].suspended).toBe(true);
		expect(recovered.cards[0].attempts).toHaveLength(1);
		deck.cards[0] = grade(deck.cards[0], false, now);
		expect(restore(deck, backup)).toEqual(deck);
		expect(() => restore({ ...empty, account: 'other' }, backup)).toThrow();
	});
	it('automatically responds and grades an activity solution', () => {
		const result = play(puzzle.fen, 'e3h3', puzzle.solution, 0);
		expect(result.solved).toBeNull();
		expect(play(result.fen, 'h3d3', puzzle.solution, 2).solved).toBe(true);
		expect(play(puzzle.fen, 'e3e2', puzzle.solution, 0).solved).toBe(false);
	});
	it('caps unique reviews but allows due same-day retries', () => {
		const deck = merge(
			empty,
			Array.from({ length: 35 }, (_, i) => ({
				...entry,
				puzzle: { ...puzzle, id: String(i) }
			})),
			now
		);
		expect(today(deck, now)).toMatchObject({ firstReviews: 30, retries: 0 });
		const mixed = {
			...deck,
			cards: deck.cards.map((c, i) => (i < 16 ? grade(c, i === 15, now) : c))
		};
		expect(today(mixed, now + 300000)).toMatchObject({
			done: 16,
			firstReviews: 14,
			retries: 15,
			waiting: 5
		});
		expect(today({ ...mixed, reviewLimit: 10 }, now + 300000)).toMatchObject({
			done: 16,
			firstReviews: 0,
			retries: 15,
			waiting: 19
		});
		expect(
			today({ ...mixed, reviewLimit: 35 }, now + 300000).firstReviews
		).toBe(19);
		deck.cards = deck.cards.map((c, i) => (i < 30 ? grade(c, false, now) : c));
		const result = today(deck, now + 600000);
		expect(result.done).toBe(30);
		expect(result.retries).toBe(30);
		expect(result.waiting).toBe(5);
		expect(result.items).toHaveLength(30);
	});
});
