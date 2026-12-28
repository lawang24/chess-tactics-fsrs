import { Chess } from 'chess.js';
import script from 'stockfish/bin/stockfish-19-lite-single.js?url';
import wasm from 'stockfish/bin/stockfish-19-lite-single.wasm?url';

export interface EngineLine {
	score: string;
	white: number;
	move: string;
	moves: string;
	depth: number;
}

export function parseLine(fen: string, message: string) {
	const match = message.match(
		/\bdepth (\d+).*? multipv ([123]) score (cp|mate) (-?\d+).*? pv (.+)/
	);
	if (!match) return;
	const [, depth, rank, unit, value, pv] = match;
	const game = new Chess(fen);
	const score = Number(value) * (game.turn() === 'w' ? 1 : -1);
	const mate = unit === 'mate';
	const moves = pv.trim().split(/\s+/).slice(0, 6);
	const line: EngineLine = {
		score:
			(score > 0 ? '+' : score < 0 ? '−' : '') +
			(mate ? 'M' + Math.abs(score) : (Math.abs(score) / 100).toFixed(2)),
		white: mate ? (score > 0 ? 100 : 0) : 100 / (1 + Math.exp(-score / 300)),
		move: moves[0],
		moves: moves.map((move) => game.move(move).san).join(' '),
		depth: Number(depth)
	};
	return { index: Number(rank) - 1, line };
}

interface Search {
	fen: string;
	lines: EngineLine[];
	update: (lines: EngineLine[], status: string) => void;
}

let worker: Worker | undefined;
let ready = false;
let searching = false;
let active: Search | undefined;
let pending: Search | undefined;

function dispose() {
	worker?.terminate();
	worker = undefined;
	ready = searching = false;
	active = pending = undefined;
}

function fail() {
	const request = pending ?? active;
	dispose();
	request?.update([], 'Engine unavailable');
}

function start() {
	if (!worker || !ready || searching || !pending) return;
	active = pending;
	pending = undefined;
	searching = true;
	worker.postMessage('position fen ' + active.fen);
	worker.postMessage('go depth 16 movetime 2500');
}

function ensureWorker() {
	if (worker) return;
	try {
		const engine = new Worker(script + '#' + encodeURIComponent(wasm));
		worker = engine;
		engine.onerror = () => {
			if (worker === engine) fail();
		};
		engine.onmessage = ({ data }) => {
			if (worker !== engine) return;
			if (data === 'uciok') {
				engine.postMessage('isready');
			} else if (data === 'readyok') {
				ready = true;
				start();
			} else if (data.startsWith('bestmove')) {
				const previous = active;
				active = undefined;
				searching = false;
				if (previous && !previous.lines[0])
					previous.update([], 'Engine unavailable');
				start();
			} else if (active && data.startsWith('info depth')) {
				try {
					const { fen, lines, update } = active;
					const result = parseLine(fen, data);
					if (!result) return;
					lines[result.index] = result.line;
					if (lines[0]) update([...lines], 'Depth ' + lines[0].depth);
				} catch {
					fail();
				}
			}
		};
		engine.postMessage('uci');
	} catch {
		fail();
	}
}

export function warmStockfish() {
	ensureWorker();
	return dispose;
}

export function analyze(
	fen: string,
	update: (lines: EngineLine[], status: string) => void
) {
	const game = new Chess(fen);
	if (game.isGameOver()) {
		update(
			[],
			game.isCheckmate()
				? 'Checkmate'
				: game.isStalemate()
					? 'Stalemate'
					: 'Draw'
		);
		return;
	}
	update([], 'Analyzing…');
	const request: Search = { fen, lines: [], update };
	pending = request;
	ensureWorker();
	start();
	return () => {
		if (pending === request) pending = undefined;
		if (active === request) {
			// UCI has no request IDs. Ignore output until bestmove ends this search.
			active = undefined;
			worker?.postMessage('stop');
		}
	};
}
