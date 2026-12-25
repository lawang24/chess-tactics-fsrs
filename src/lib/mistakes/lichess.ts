import { Chess } from 'chess.js';
import { line } from './local';
import { replaceState } from '$app/navigation';
import { resolve } from '$app/paths';
const host = 'https://lichess.org';
const client_id = 'chess-tactics-fsrs';
const flowKey = 'mistakes.oauth';
const tokenKey = 'mistakes.access';

function encode(bytes: Uint8Array) {
	return btoa(String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '');
}

function redirect() {
	return location.origin + location.pathname;
}

export async function connect() {
	const verifier = encode(crypto.getRandomValues(new Uint8Array(48)));
	const state = crypto.randomUUID();
	const challenge = await crypto.subtle.digest(
		'SHA-256',
		new TextEncoder().encode(verifier)
	);
	sessionStorage.setItem(flowKey, JSON.stringify({ verifier, state }));
	location.assign(
		host +
			'/oauth?' +
			new URLSearchParams({
				client_id,
				state,
				redirect_uri: redirect(),
				scope: 'puzzle:read puzzle:write',
				response_type: 'code',
				code_challenge_method: 'S256',
				code_challenge: encode(new Uint8Array(challenge))
			})
	);
}

export function disconnect() {
	sessionStorage.removeItem(tokenKey);
}

export async function authorize(): Promise<{
	token: string;
	canWrite?: boolean;
} | null> {
	const params = new URLSearchParams(location.search);
	if (!params.has('code') && !params.has('error'))
		return JSON.parse(sessionStorage.getItem(tokenKey) ?? 'null');
	const flow = JSON.parse(sessionStorage.getItem(flowKey) ?? 'null');
	sessionStorage.removeItem(flowKey);
	await new Promise<void>((ready) => setTimeout(ready, 0));
	replaceState(resolve('/'), {});
	if (!flow || params.get('state') !== flow.state || !params.get('code'))
		throw new Error(
			'Lichess connection cancelled or expired. Please reconnect.'
		);
	const response = await fetch(host + '/api/token', {
		method: 'POST',
		body: new URLSearchParams({
			client_id,
			redirect_uri: redirect(),
			grant_type: 'authorization_code',
			code: params.get('code')!,
			code_verifier: flow.verifier
		})
	});
	if (!response.ok)
		throw new Error('Lichess authorization failed. Please reconnect.');
	const { access_token: token, scope } = await response.json();
	const session = {
		token,
		canWrite:
			typeof scope === 'string'
				? scope.split(' ').includes('puzzle:write')
				: true
	};
	sessionStorage.setItem(tokenKey, JSON.stringify(session));
	return session;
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
	token: string,
	since: number
): Promise<Activity[]> {
	const query = since ? 'since=' + since : 'max=100';
	const response = await fetch(host + '/api/puzzle/activity?' + query, {
		headers: {
			Authorization: 'Bearer ' + token,
			Accept: 'application/x-ndjson'
		}
	});
	if (response.status === 429)
		throw new Error('Lichess is busy. Wait a minute before syncing again.');
	if ([401, 403].includes(response.status)) {
		disconnect();
		throw new Error('Lichess permission expired. Reconnect to sync.');
	}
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
	token: string,
	angle: string,
	difficulty: string,
	result?: { id: string; win: boolean }
): Promise<Batch> {
	const query = new URLSearchParams(
		result
			? { nb: difficulty === 'normal' ? '1' : '0' }
			: { nb: '1', difficulty }
	);
	const response = await fetch(
		host + '/api/puzzle/batch/' + encodeURIComponent(angle) + '?' + query,
		{
			method: result ? 'POST' : 'GET',
			headers: {
				Authorization: 'Bearer ' + token,
				...(result && { 'Content-Type': 'application/json' })
			},
			body: result
				? JSON.stringify({ solutions: [{ ...result, rated: true }] })
				: undefined
		}
	);
	if ([401, 403].includes(response.status))
		throw new Error('Reconnect to grant puzzle read and write access.');
	if (response.status === 429)
		throw new Error('Lichess is busy. Wait a minute before trying again.');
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
