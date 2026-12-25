import { Chess } from 'chess.js';

export interface FenValidationResult {
	ok: boolean;
	error?: string;
}

export interface MoveInput {
	from: string;
	to: string;
	promotion?: string;
}

export interface LegalMove {
	from: string;
	to: string;
	san: string;
	lan: string;
	before: string;
	after: string;
}

export interface AppliedMove {
	fen: string;
	san: string;
	uci: string;
}

export function validateFen(fen: string): FenValidationResult {
	try {
		new Chess(fen);
		return { ok: true };
	} catch (error) {
		return {
			ok: false,
			error: error instanceof Error ? error.message : 'Invalid FEN.'
		};
	}
}

export function getLegalMoves(fen: string): LegalMove[] {
	const chess = new Chess(fen);
	return chess.moves({ verbose: true }).map((move) => ({
		from: move.from,
		to: move.to,
		san: move.san,
		lan: move.lan,
		before: move.before,
		after: move.after
	}));
}

export function applyMove(fen: string, move: string | MoveInput): AppliedMove {
	const chess = new Chess(fen);
	const result = chess.move(move as Parameters<Chess['move']>[0]);

	if (!result) {
		throw new Error('Illegal move.');
	}

	return {
		fen: chess.fen(),
		san: result.san,
		uci: moveToUci(result)
	};
}

export function applyUciMove(fen: string, uci: string): AppliedMove {
	return applyMove(fen, parseUciMove(uci));
}

export function normalizeMoveToUci(fen: string, input: string): string {
	const trimmed = input.trim();

	if (!trimmed) {
		throw new Error('Enter a move.');
	}

	if (isUciMove(trimmed)) {
		return trimmed.toLowerCase();
	}

	const chess = new Chess(fen);
	const result = chess.move(trimmed, { strict: false });

	if (!result) {
		throw new Error('Illegal move.');
	}

	return moveToUci(result);
}

export function deriveFenFromPgn(pgn: string, initialPly: number): string {
	if (!Number.isInteger(initialPly) || initialPly < 0) {
		throw new Error('initialPly must be a non-negative integer.');
	}

	const chess = new Chess();
	chess.loadPgn(pgn, { strict: false });
	const history = chess.history({ verbose: true });

	if (initialPly >= history.length) {
		throw new Error('initialPly is outside the PGN move count.');
	}

	return history[initialPly].after;
}

export function boardFromFen(fen: string): string[][] {
	return new Chess(fen).board().map((row) =>
		row.map((piece) => {
			if (!piece) {
				return '';
			}

			return piece.color === 'w'
				? piece.type.toUpperCase()
				: piece.type.toLowerCase();
		})
	);
}

function parseUciMove(uci: string): MoveInput {
	const normalized = uci.trim().toLowerCase();

	if (!isUciMove(normalized)) {
		throw new Error('Move must use UCI notation, such as e2e4 or e7e8q.');
	}

	return {
		from: normalized.slice(0, 2),
		to: normalized.slice(2, 4),
		promotion: normalized.slice(4, 5) || undefined
	};
}

function isUciMove(move: string): boolean {
	return /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(move.trim());
}

function moveToUci(move: {
	from: string;
	to: string;
	promotion?: string;
}): string {
	return `${move.from}${move.to}${move.promotion ?? ''}`.toLowerCase();
}
