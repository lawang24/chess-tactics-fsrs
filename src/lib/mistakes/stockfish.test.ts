import { expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { analyze, parseLine } from './stockfish';

it('presents black evaluations from White’s perspective and converts UCI to SAN', () => {
	const game = new Chess();
	game.move('e4');
	expect(
		parseLine(
			game.fen(),
			'info depth 12 seldepth 16 multipv 2 score cp 53 nodes 123 pv c7c5 g1f3'
		)
	).toMatchObject({
		index: 1,
		line: { score: '−0.53', moves: 'c5 Nf3', depth: 12 }
	});
});
it('reports forced mate and detects a terminal board without a worker', () => {
	const game = new Chess();
	for (const move of ['f3', 'e5', 'g4']) game.move(move);
	expect(
		parseLine(game.fen(), 'info depth 8 multipv 1 score mate 1 pv d8h4')
	).toMatchObject({ line: { score: '−M1', moves: 'Qh4#', white: 0 } });
	game.move('Qh4');
	analyze(game.fen(), (lines, status) => {
		expect(status).toBe('Checkmate');
		expect(lines).toEqual([]);
	});
});
