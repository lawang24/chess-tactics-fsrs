import { describe, expect, it } from 'vitest';

import {
	applyMove,
	deriveFenFromPgn,
	getLegalMoves,
	normalizeMoveToUci,
	validateFen
} from './index';

const startingFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('chess helpers', () => {
	it('validates FEN strings', () => {
		expect(validateFen(startingFen).ok).toBe(true);
		expect(validateFen('not a fen').ok).toBe(false);
	});

	it('lists legal moves', () => {
		const moves = getLegalMoves(startingFen);
		expect(moves.some((move) => move.san === 'e4')).toBe(true);
	});

	it('applies legal moves', () => {
		const result = applyMove(startingFen, 'e4');
		expect(result.san).toBe('e4');
		expect(result.fen).toContain(' b ');
	});

	it('normalizes SAN and UCI move input to UCI', () => {
		expect(normalizeMoveToUci(startingFen, 'e2e4')).toBe('e2e4');
		expect(normalizeMoveToUci(startingFen, 'Nf3')).toBe('g1f3');
	});

	it('derives the puzzle start FEN from PGN and initial ply', () => {
		const pgn = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6';
		const fen = deriveFenFromPgn(pgn, 3);

		expect(fen).toBe(
			'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'
		);
	});

	it('treats Lichess initialPly as the last played move before the puzzle starts', () => {
		const pgn = '1. e4 e5 2. Nf3 Nc6';
		const fen = deriveFenFromPgn(pgn, 1);

		expect(fen).toContain(' w ');
		expect(normalizeMoveToUci(fen, 'Nf3')).toBe('g1f3');
	});
});
