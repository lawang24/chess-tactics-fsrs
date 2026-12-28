import { createEmptyCard, fsrs, Rating } from 'ts-fsrs';
import type { Puzzle } from '../src/lib/mistakes/lichess';
import { expect, type APIRequestContext } from '@playwright/test';
export const app = { 'X-Chess-App': '1' };
export async function login(request: APIRequestContext, code: string) {
	const redirect = 'http://127.0.0.1:5189/';
	const start = await request.post('/api/login', {
		headers: app,
		data: { redirect }
	});
	const state = new URL((await start.json()).url).searchParams.get('state');
	const result = await request.post('/api/login', {
		// Playwright's HTTP client omits Secure cookies on loopback HTTP.
		headers: { ...app, Cookie: start.headers()['set-cookie'].split(';')[0] },
		data: { code, state, redirect }
	});
	expect(result.status()).toBe(200);
	expect(await result.json()).toEqual({ account: code, canWrite: true });
	const cookie = result
		.headersArray()
		.find((h) => h.value.startsWith('__Host-chess-session='))!;
	return {
		...app,
		Cookie: cookie.value.split(';')[0],
		'X-Chess-Account': code
	};
}

export function dueCard(puzzle: Puzzle) {
	const missed = Date.now() - 86400000;
	const date = new Date(missed);
	return {
		puzzle,
		missed,
		suspended: false,
		attempts: [{ time: missed, solved: false }],
		card: fsrs().repeat(createEmptyCard(date), date)[Rating.Again].card
	};
}
export async function seedReviews(
	request: APIRequestContext,
	account: string,
	puzzles: Puzzle[],
	reviewLimit?: number
) {
	const headers = await login(request, account);
	const deck = await (await request.get('/api/deck', { headers })).json();
	expect(
		(
			await request.patch('/api/deck', {
				headers,
				data: { ...deck, reviewLimit, cards: puzzles.map(dueCard) }
			})
		).ok()
	).toBe(true);
}
