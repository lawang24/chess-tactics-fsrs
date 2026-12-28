import { checkLimit } from './rateLimit';
import { Chess } from 'chess.js';
import { line } from './local';
import { replaceState } from '$app/navigation';
import { resolve } from '$app/paths';
type Session = { account: string; canWrite: boolean };

export class SessionExpired extends Error {}

export async function api(
	path: string,
	account?: string,
	init: RequestInit = {}
) {
	const headers = new Headers(init.headers);
	headers.set('X-Chess-App', '1');
	if (account) headers.set('X-Chess-Account', account);
	const response = await fetch(path, { ...init, headers, redirect: 'error' });
	if (response.status === 401)
		throw new SessionExpired(
			'Session expired or account changed. Please reconnect.'
		);
	return response;
}

async function login(code?: string, state?: string | null) {
	const response = await api('/api/login', undefined, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ code, state, redirect: location.origin + '/' })
	});
	checkLimit(response, 'connecting to Lichess');
	if (!response.ok)
		throw new Error('Lichess authorization failed. Please reconnect.');
	return response.json();
}

export async function connect() {
	location.assign((await login()).url);
}

export async function disconnect() {
	const response = await api('/api/session', undefined, { method: 'DELETE' });
	if (!response.ok) throw new Error('Could not disconnect. Please try again.');
}

export async function authorize(): Promise<Session | null> {
	sessionStorage.removeItem('mistakes.access');
	sessionStorage.removeItem('mistakes.oauth');
	const params = new URLSearchParams(location.search);
	if (params.has('code') || params.has('error')) {
		await new Promise<void>((ready) => setTimeout(ready, 0));
		replaceState(resolve('/'), {});
		const code = params.get('code');
		if (!code || params.has('error'))
			throw new Error(
				'Lichess connection cancelled or expired. Please reconnect.'
			);
		return login(code, params.get('state'));
	}
	const response = await api('/api/session');
	if (!response.ok)
		throw new Error('Could not check your session. Reload to try again.');
	return response.json();
}

export interface Activity {
	date: number;
	win: boolean;
	puzzle: {
		id: string;
		fen: string;
		solution: string[];
		rating: number;
		themes: string[];
		plays: number;
		lastMove: string;
	};
}

export async function activity(
	account: string,
	since: number
): Promise<Activity[]> {
	const query = since ? 'since=' + since : 'max=100';
	const response = await api('/api/puzzle/activity?' + query, account);
	checkLimit(response, 'syncing puzzle history');
	if (!response.ok) throw new Error('Lichess sync failed. Try again later.');
	return (await response.text())
		.split('\n')
		.filter((line) => line.trim())
		.map((line) => JSON.parse(line));
}

interface BatchPuzzle {
	game: { pgn: string };
	puzzle: Omit<Activity['puzzle'], 'fen' | 'lastMove'>;
}
interface Batch {
	puzzles: BatchPuzzle[];
	glicko?: { rating: number };
	rounds?: { id: string; win: boolean; ratingDiff: number }[];
}

export function position(entry: BatchPuzzle): Activity['puzzle'] {
	const game = new Chess();
	game.loadPgn(entry.game.pgn);
	const lastMove = game.history({ verbose: true }).at(-1)?.lan;
	if (
		!lastMove ||
		!entry.puzzle.solution.length ||
		entry.puzzle.solution.length % 2 === 0
	)
		throw new Error('Invalid Lichess puzzle.');
	const puzzle = { ...entry.puzzle, fen: game.fen(), lastMove };
	line(puzzle);
	return puzzle;
}

export async function batch(
	account: string,
	angle: string,
	difficulty: string,
	result?: { id: string; win: boolean }
): Promise<Batch> {
	const query = new URLSearchParams(
		result
			? { nb: difficulty === 'normal' ? '1' : '0' }
			: { nb: '1', difficulty }
	);
	const response = await api(
		'/api/puzzle/batch/' + encodeURIComponent(angle) + '?' + query,
		account,
		{
			method: result ? 'POST' : 'GET',
			headers: {
				...(result && { 'Content-Type': 'application/json' })
			},
			body: result
				? JSON.stringify({ solutions: [{ ...result, rated: true }] })
				: undefined
		}
	);
	if ([401, 403].includes(response.status))
		throw new Error('Reconnect to grant puzzle read and write access.');
	checkLimit(
		response,
		result ? 'submitting your result' : 'loading a rated puzzle'
	);
	if (!response.ok) throw new Error('Could not reach Lichess.');
	const data: Batch = await response.json();
	if (
		result &&
		!data.rounds?.some(
			(round) => round.id === result.id && round.win === result.win
		)
	)
		throw new Error('Lichess did not confirm this result.');
	return data;
}
