import { checkLimit } from './rateLimit';
import { openDB } from 'idb';
import type { Deck } from './local';
import { api } from './lichess';

export async function browserDeck(account: string): Promise<Deck | undefined> {
	if (
		!indexedDB.databases ||
		!(await indexedDB.databases()).some(
			(db) => db.name === 'chess-tactics-local'
		)
	)
		return;
	const db = await openDB('chess-tactics-local');
	try {
		return await db.get('decks', account);
	} finally {
		db.close();
	}
}

async function request(account: string, patch?: Deck) {
	const response = await api('/api/deck', account, {
		method: patch ? 'PATCH' : 'GET',
		headers: {
			'Content-Type': 'application/json'
		},
		body: patch ? JSON.stringify(patch) : undefined
	});
	checkLimit(response, patch ? 'saving your deck' : 'loading your deck');
	if (!response.ok) {
		const body = await response.json().catch(() => null);
		throw new Error(body?.error ?? 'Could not reach your deck. Try again.');
	}
	return response.json();
}

export async function load(account: string): Promise<Deck> {
	return request(account);
}

export async function save(
	account: string,
	previous: Deck,
	next: Deck
): Promise<Deck> {
	if (previous.reviewLimit === undefined && next.reviewLimit !== undefined)
		throw new Error('This server does not support account review limits yet.');
	if (previous.settings === undefined && next.settings != null)
		throw new Error(
			'The deck server needs an update before it can save training settings.'
		);
	// Deck operations preserve the object identity of unchanged cards.
	const unchanged = new Set(previous.cards);
	const cards = next.cards.filter((card) => !unchanged.has(card));
	const { revision } = await request(account, { ...next, cards });
	return { ...next, revision };
}
